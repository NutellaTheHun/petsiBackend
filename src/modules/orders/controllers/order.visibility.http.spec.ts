import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Order } from '../entities/order.entity';
import { getOrdersTestingModule } from '../utils/order-testing.module';

const P = `t${Date.now()}`;

/**
 * Orders belong to the one store: every caller sees every order, whatever
 * locations (none here) the caller's token carries.
 */
describe('order controller (visibility)', () => {
    let app: INestApplication;
    let orderRepo: Repository<Order>;
    let order: Order;

    const nonOwner: TestUser = { isOwner: false, locations: [] };

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule();
        orderRepo = module.get(getRepositoryToken(Order));
        order = await orderRepo.save(
            orderRepo.create({
                recipient: `${P}-visible`,
                fulfillmentDate: new Date(),
                fulfillmentType: 'pickup',
                isFrozen: false,
            }),
        );

        ({ app } = await createHttpTestApp(module, { user: () => nonOwner }));
    });

    afterAll(async () => {
        await orderRepo.delete(order.id);
        await app.close();
    });

    it('lists the order for a non-owner with no locations', async () => {
        const res = await request(app.getHttpServer())
            .get('/orders')
            .query({ search: `${P}-visible` });
        expect(res.status).toBe(200);
        const ids = (res.body as { items: { id: number }[] }).items.map(
            (o) => o.id,
        );
        expect(ids).toContain(order.id);
    });

    it('returns the order by id for a non-owner with no locations', async () => {
        const res = await request(app.getHttpServer()).get(
            `/orders/${order.id}`,
        );
        expect(res.status).toBe(200);
        expect((res.body as { id: number }).id).toBe(order.id);
    });
});
