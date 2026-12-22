import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { OrderResponseDto } from '../../orders/dto/order/order-response.dto';
import { Order } from '../../orders/entities/order.entity';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import {
    deleteConnectionOrders,
    SquareTestUtil,
} from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';
import { SquareOrderIngestService } from './square-order-ingest.service';

const P = `t${Date.now()}`;
const SQ_LOCATION = `${P}-sq-loc`;
const VAR_PIE = `${P}-var-pie`;

const squareOrder = (version: number, quantity: string): Square.Order => ({
    id: `${P}-order`,
    locationId: SQ_LOCATION,
    state: 'OPEN',
    version,
    fulfillments: [
        {
            type: 'PICKUP',
            state: 'PROPOSED',
            pickupDetails: {
                pickupAt: '2026-11-02T15:00:00Z',
                recipient: { displayName: 'Jane Doe', phoneNumber: '555-0100' },
            },
        },
    ],
    lineItems: [
        {
            uid: 'l-pie',
            name: 'Apple Pie',
            quantity,
            catalogObjectId: VAR_PIE,
            basePriceMoney: { amount: 1250n, currency: 'USD' },
        },
    ],
});

/**
 * Cache freshness for a write outside the controller: a Square ingest update
 * goes through `OrderService.update`, which invalidates the order's cached
 * `findOne`, so a GET cached just before returns the new version.
 */
describe('square ingest (order cache freshness)', () => {
    let module: TestingModule;
    let app: INestApplication;
    let ingestService: SquareOrderIngestService;
    let orderRepo: Repository<Order>;
    let connectionRepo: Repository<SquareConnection>;
    let menuItemRepo: Repository<MenuItem>;
    let sizeRepo: Repository<MenuItemSize>;
    let locationUtil: LocationTestUtil;

    let business: Business;
    let location: Location;
    let connection: SquareConnection;

    const owner: TestUser = { isOwner: true, locations: [] };

    beforeAll(async () => {
        module = await getSquareTestingModule();
        ingestService = module.get(SquareOrderIngestService);
        orderRepo = module.get(getRepositoryToken(Order));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        locationUtil = module.get(LocationTestUtil);

        business = await seedBusiness(
            sizeRepo.manager.getRepository(Business),
            P,
        );
        ({
            locations: [location],
        } = await locationUtil.seedLocations(P, 1, business));
        const large = await sizeRepo.save({
            businessId: business.id,
            name: `${P} Large`,
        });
        const applePie = await menuItemRepo.save(
            menuItemRepo.create({
                businessId: business.id,
                name: `${P} Apple Pie`,
                type: MENU_ITEM_TYPES.SINGLE,
                sizes: [large],
            }),
        );
        connection = await module
            .get(SquareTestUtil)
            .seedConnection(P, business);
        await connectionRepo.manager.save(SquareLocationLink, {
            connectionId: connection.id,
            squareLocationId: SQ_LOCATION,
            squareName: `${P} Main`,
            timezone: 'America/New_York',
            enabled: true,
            locationId: location.id,
        });
        await connectionRepo.manager.save(SquareVariationLink, {
            connectionId: connection.id,
            squareVariationId: VAR_PIE,
            squareItemId: `${VAR_PIE}-item`,
            squareItemName: VAR_PIE,
            squareVariationName: 'Large',
            menuItemId: applePie.id,
            menuItemSizeId: large.id,
        });

        ({ app } = await createHttpTestApp(module, { user: () => owner }));
    });

    afterAll(async () => {
        await deleteConnectionOrders(orderRepo.manager, connection.id);
        // Every Square row cascades with its connection
        await connectionRepo.delete(connection.id);
        await menuItemRepo.delete({ businessId: business.id });
        await sizeRepo.delete({ businessId: business.id });
        await locationUtil.deleteLocations(P, [location]);
        await sizeRepo.manager.getRepository(Business).delete(business.id);
        await app.close();
    });

    it('a GET after a Square ingest update returns the new version, though cached just before', async () => {
        const created = await ingestService.ingest(
            connection,
            squareOrder(1, '2'),
        );
        if (created.outcome !== 'created') throw new Error(created.outcome);
        const path = `/orders/${created.orderId}`;

        const first = await request(app.getHttpServer()).get(path);
        expect(first.status).toBe(200);
        expect((first.body as OrderResponseDto).version).toBe(1);

        expect(
            await ingestService.ingest(connection, squareOrder(2, '5')),
        ).toEqual({ outcome: 'updated', orderId: created.orderId });

        const second = await request(app.getHttpServer()).get(path);
        expect(second.status).toBe(200);
        expect((second.body as OrderResponseDto).version).toBe(2);
    });
});
