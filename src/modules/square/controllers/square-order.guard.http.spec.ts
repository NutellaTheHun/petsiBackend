import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Order } from '../../orders/entities/order.entity';
import { SquareOrderLink } from '../entities/square-order-link.entity';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { SquareTestUtil } from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';

const P = `t${Date.now()}`;

/** Roles are still carried per location until roles move onto the user. */
const withRole = (role: string): TestUser => ({
    isOwner: false,
    locations: [{ locationId: 1, roles: [role] }],
});

/**
 * Access and wiring for Detach: an admin or manager. Detach behaviour is
 * covered by `square-order-ingest.service.spec.ts`.
 */
describe('square order controller (access + wiring)', () => {
    let app: INestApplication;
    let orderRepo: Repository<Order>;
    let orderLinkRepo: Repository<SquareOrderLink>;
    let connectionRepo: Repository<SquareConnection>;
    let testCtx: DatabaseTestContext;

    let connection: SquareConnection;
    let locationLink: SquareLocationLink;
    let currentUser: TestUser | undefined;

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        orderRepo = module.get(getRepositoryToken(Order));
        orderLinkRepo = module.get(getRepositoryToken(SquareOrderLink));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));

        connection = await module.get(SquareTestUtil).seedConnection(P);
        locationLink = await connectionRepo.manager.save(SquareLocationLink, {
            connectionId: connection.id,
            squareLocationId: `${P}-sq-loc`,
            squareName: `${P} Main`,
            enabled: true,
        });

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        // Every Square row cascades with its connection
        await connectionRepo.delete(connection.id);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        currentUser = withRole(ROLE_MANAGER);
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function seedLinkedOrder(): Promise<Order> {
        const order = await orderRepo.save({
            recipient: `${P} Jane`,
            fulfillmentDate: new Date('2026-11-02T15:00:00Z'),
            fulfillmentType: 'pickup',
        });
        testCtx.addCleanupFunction(async () => {
            await orderRepo.delete(order.id);
        });
        await orderLinkRepo.save({
            connectionId: connection.id,
            squareOrderId: `${P}-order`,
            squareVersion: '1',
            locationLinkId: locationLink.id,
            orderId: order.id,
            lineMap: { 'l-1': [1] },
        });
        testCtx.addCleanupFunction(async () => {
            await orderLinkRepo.delete({ connectionId: connection.id });
        });
        return order;
    }

    const detach = (orderId: number) =>
        request(app.getHttpServer()).post(`/square/orders/${orderId}/detach`);

    const linkStatus = async () =>
        (
            await orderLinkRepo.findOneByOrFail({
                connectionId: connection.id,
                squareOrderId: `${P}-order`,
            })
        ).status;

    it.each([ROLE_MANAGER, ROLE_ADMIN])('lets a %s detach', async (role) => {
        const order = await seedLinkedOrder();
        currentUser = withRole(role);
        expect((await detach(order.id)).status).toBe(204);
        expect(await linkStatus()).toBe('detached');
    });

    it('rejects staff with 403', async () => {
        const order = await seedLinkedOrder();
        currentUser = withRole(ROLE_STAFF);
        expect((await detach(order.id)).status).toBe(403);
        expect(await linkStatus()).toBe('linked');
    });

    it('rejects an unauthenticated caller with 401', async () => {
        const order = await seedLinkedOrder();
        currentUser = undefined;
        expect((await detach(order.id)).status).toBe(401);
    });

    it('404s an order not imported from Square', async () => {
        const order = await orderRepo.save({
            recipient: `${P} Walk-in`,
            fulfillmentDate: new Date('2026-11-02T15:00:00Z'),
            fulfillmentType: 'pickup',
        });
        testCtx.addCleanupFunction(async () => {
            await orderRepo.delete({ id: order.id });
        });
        expect((await detach(order.id)).status).toBe(404);
    });
});
