import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Location } from '../../locations/entities/location.entity';
import { seedLocation } from '../../locations/utils/location-test.util';
import { Order } from '../entities/order.entity';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderTestingUtil } from '../utils/order-testing.util';

const P = `t${Date.now()}`;

/**
 * Guard-only checks for `POST /orders`: the full create path is covered by
 * `order.service.spec.ts`. An incomplete body that reaches validation (400)
 * shows the request got past `RoleGuard`. Also: a `PUT` to an order the
 * caller's locations can't see is a 404 before any business validation.
 */
describe('order controller (location scope enforcement)', () => {
    let app: INestApplication;
    let locationId: number;
    let currentUser: TestUser;
    let orderRepo: Repository<Order>;
    let locationRepo: Repository<Location>;
    let hiddenLocation: Location;
    let hiddenOrder: Order;

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule();
        const testingUtil = module.get(OrderTestingUtil);
        locationId = await testingUtil.getDefaultLocationId();
        orderRepo = module.get(getRepositoryToken(Order));
        locationRepo = module.get(getRepositoryToken(Location));

        // An order at a location the caller isn't assigned to.
        hiddenLocation = await seedLocation(
            locationRepo,
            P,
            { id: await testingUtil.getDefaultBusinessId() },
            'hidden-location',
        );
        hiddenOrder = await orderRepo.save(
            orderRepo.create({
                recipient: `${P}-hidden`,
                fulfillmentDate: new Date(),
                fulfillmentType: 'pickup',
                isFrozen: false,
                locationId: hiddenLocation.id,
            }),
        );

        currentUser = {
            isOwner: false,
            locations: [{ locationId, roles: ['staff'] }],
        };

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await orderRepo.delete(hiddenOrder.id);
        await locationRepo.delete(hiddenLocation.id);
        await app.close();
    });

    it('rejects a locationId the caller is not assigned to with 403', async () => {
        const res = await request(app.getHttpServer())
            .post('/orders')
            .send({ locationId: 9_999_999 });
        expect(res.status).toBe(403);
    });

    it('rejects a body with no locationId with 403', async () => {
        const res = await request(app.getHttpServer()).post('/orders').send({});
        expect(res.status).toBe(403);
    });

    it('lets a caller assigned to the location through to validation', async () => {
        const res = await request(app.getHttpServer())
            .post('/orders')
            .send({ locationId });
        expect(res.status).toBe(400);
    });

    it('returns 404, not VALIDATION_ERROR, for a PUT to an order at a location the caller cannot see, even with a business-invalid body', async () => {
        // Passes the DTO layer but breaks business rules: a delivery with no
        // address, a missing category and a changed location.
        const res = await request(app.getHttpServer())
            .put(`/orders/${hiddenOrder.id}`)
            .send({
                recipient: `${P}-hidden`,
                fulfillmentDate: new Date().toISOString(),
                fulfillmentType: 'delivery',
                fulfillmentContactName: null,
                deliveryAddress: null,
                phoneNumber: null,
                email: null,
                note: null,
                isFrozen: false,
                status: 'ACTIVE',
                categoryId: 9_999_999,
                locationId,
                orderedItems: [],
                recurrenceSchedule: null,
                version: hiddenOrder.version,
            });
        expect(res.status).toBe(404);
        expect((res.body as { code?: string }).code).not.toBe(
            'VALIDATION_ERROR',
        );
        expect(JSON.stringify(res.body)).not.toContain('validationErrors');
    });
});
