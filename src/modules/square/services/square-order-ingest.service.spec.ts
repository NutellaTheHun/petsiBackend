import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { OrderController } from '../../orders/controllers/order.controller';
import { OrderCategory } from '../../orders/entities/order-category.entity';
import { Order } from '../../orders/entities/order.entity';
import { OrderService } from '../../orders/services/order.service';
import { ORDER_STATUSES } from '../../orders/utils/order-statuses';
import { OrderDto } from '../../orders/dto/order/order.dto';
import { orderMenuItemToRowDto } from '../../orders/utils/entity-transformers/order-menu-item.dto.transformer';
import {
    ORDER_DTO_RELATIONS,
    orderToDto,
} from '../../orders/utils/entity-transformers/order.dto.transformer';
import { newOrderDto } from '../../orders/utils/order-testing.util';
import { OrderMenuItemRowDto } from '../../orders/dto/order-menu-item/order-menu-item-row.dto';
import { RecurringOrderScheduleDto } from '../../orders/dto/recurring-order-schedule/recurring-order-schedule.dto';
import { OCCURRENCE_TYPES } from '../../orders/utils/occurence-types';
import { plainToInstance } from 'class-transformer';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RevisionHistoryService } from '../../revision-history/revision-history.service';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareOrderLink } from '../entities/square-order-link.entity';
import { SquareUnresolvedLine } from '../entities/square-unresolved-line.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import { SquareTestUtil } from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';
import { SquareOrderDetachService } from './square-order-detach.service';
import { SquareOrderIngestService } from './square-order-ingest.service';
import { SquareOrderIssueService } from './square-order-issue.service';
import { SquareClientFactory } from '../client/square-client.factory';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';

const P = `t${Date.now()}`;

const SQ_LOCATION = `${P}-sq-loc`;
const SQ_LOCATION_DISABLED = `${P}-sq-loc-disabled`;
const SQ_LOCATION_UNMAPPED = `${P}-sq-loc-unmapped`;
const VAR_PIE = `${P}-var-pie`;
const VAR_CHERRY = `${P}-var-cherry`;
const VAR_UNMAPPED = `${P}-var-unmapped`;
const VAR_DISABLED = `${P}-var-disabled`;

// ─── Square fixtures (recipients fake, tenders stripped) ────────────────────

const pickup = (pickupAt = '2026-11-02T15:00:00Z'): Square.Fulfillment => ({
    type: 'PICKUP',
    state: 'PROPOSED',
    pickupDetails: {
        pickupAt,
        recipient: {
            displayName: 'Jane Doe',
            phoneNumber: '555-0100',
            emailAddress: 'jane@example.com',
        },
    },
});

const line = (
    uid: string,
    catalogObjectId: string | undefined,
    quantity = '1',
    name = 'Item',
): Square.OrderLineItem => ({
    uid,
    name,
    quantity,
    catalogObjectId,
    basePriceMoney: { amount: 1250n, currency: 'USD' },
});

let orderSeq = 0;
const newOrderId = () => `${P}-order-${++orderSeq}`;

const squareOrder = (overrides: Partial<Square.Order>): Square.Order => ({
    id: newOrderId(),
    locationId: SQ_LOCATION,
    state: 'OPEN',
    version: 1,
    fulfillments: [pickup()],
    lineItems: [line('l-pie', VAR_PIE, '2', 'Apple Pie')],
    totalMoney: { amount: 2500n, currency: 'USD' },
    ...overrides,
});

describe('SquareOrderIngestService', () => {
    let module: TestingModule;
    let ingestService: SquareOrderIngestService;
    let orderService: OrderService;
    let detachService: SquareOrderDetachService;
    let orderController: OrderController;
    let requestContext: TestRequestContextService;
    let orderRepo: Repository<Order>;
    let orderLinkRepo: Repository<SquareOrderLink>;
    let unresolvedRepo: Repository<SquareUnresolvedLine>;
    let issueRepo: Repository<SquareOrderIssue>;
    let locationLinkRepo: Repository<SquareLocationLink>;
    let variationRepo: Repository<SquareVariationLink>;
    let connectionRepo: Repository<SquareConnection>;
    let categoryRepo: Repository<OrderCategory>;
    let menuItemRepo: Repository<MenuItem>;
    let sizeRepo: Repository<MenuItemSize>;
    let locationUtil: LocationTestUtil;
    let testCtx: DatabaseTestContext;

    let business: Business;
    let location: Location;
    let squareCategory: OrderCategory;
    let otherCategory: OrderCategory;
    let connection: SquareConnection;
    let mainLink: SquareLocationLink;
    let large: MenuItemSize;
    let applePie: MenuItem;
    let cherryPie: MenuItem;
    let scone: MenuItem;

    /** Staff and controller calls run as an owner. */
    const asStaff = <T>(fn: () => Promise<T>) =>
        requestContext.runWithContext({ isOwner: true }, fn);

    const loadOrder = (id: number) =>
        orderRepo.findOneOrFail({
            where: { id },
            relations: ORDER_DTO_RELATIONS,
        });

    /**
     * The full DTO echoing `order`, with `merge` on top. Rows in
     * `merge.orderedItems` are added before the stored items echoed; a row
     * without contained items gets `[]`.
     */
    const withAddedItems = (
        order: Order,
        merge: Omit<Partial<OrderDto>, 'orderedItems'> & {
            orderedItems?: Partial<OrderMenuItemRowDto>[];
        } = {},
    ): OrderDto => {
        const { orderedItems, ...rest } = merge;
        return orderToDto(
            order,
            orderedItems
                ? {
                      ...rest,
                      orderedItems: [
                          ...orderedItems.map((row) =>
                              plainToInstance(OrderMenuItemRowDto, {
                                  ...row,
                                  containerOrderMenuItems:
                                      row.containerOrderMenuItems ?? [],
                              }),
                          ),
                          ...order.orderedItems.map((item) =>
                              orderMenuItemToRowDto(item),
                          ),
                      ],
                  }
                : rest,
        );
    };

    const linkFor = (squareOrderId: string) =>
        orderLinkRepo.findOne({
            where: { connectionId: connection.id, squareOrderId },
        });

    const linesFor = (squareOrderId: string) =>
        unresolvedRepo.find({
            where: { connectionId: connection.id, squareOrderId },
            order: { squareLineUid: 'ASC' },
        });

    const items = (order: Order) =>
        order.orderedItems
            .map((item) => ({
                menuItemId: item.menuItem.id,
                quantity: item.quantity,
            }))
            .sort((a, b) => a.menuItemId - b.menuItemId);

    beforeAll(async () => {
        module = await getSquareTestingModule();
        ingestService = module.get(SquareOrderIngestService);
        orderService = module.get(OrderService);
        detachService = module.get(SquareOrderDetachService);
        orderController = module.get(OrderController);
        requestContext = module.get(RequestContextService);
        orderRepo = module.get(getRepositoryToken(Order));
        orderLinkRepo = module.get(getRepositoryToken(SquareOrderLink));
        unresolvedRepo = module.get(getRepositoryToken(SquareUnresolvedLine));
        issueRepo = module.get(getRepositoryToken(SquareOrderIssue));
        locationLinkRepo = module.get(getRepositoryToken(SquareLocationLink));
        variationRepo = module.get(getRepositoryToken(SquareVariationLink));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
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
        [squareCategory, otherCategory] = await categoryRepo.save([
            { businessId: business.id, name: `${P} Square` },
            { businessId: business.id, name: `${P} Catering` },
        ]);
        large = await sizeRepo.save({
            businessId: business.id,
            name: `${P} Large`,
        });
        [applePie, cherryPie, scone] = await menuItemRepo.save(
            [`${P} Apple Pie`, `${P} Cherry Pie`, `${P} Scone`].map((name) =>
                menuItemRepo.create({
                    businessId: business.id,
                    name,
                    type: MENU_ITEM_TYPES.SINGLE,
                    sizes: [large],
                }),
            ),
        );

        connection = await module
            .get(SquareTestUtil)
            .seedConnection(P, business, {
                defaultOrderCategoryId: squareCategory.id,
            });
        [mainLink] = await locationLinkRepo.save([
            {
                connectionId: connection.id,
                squareLocationId: SQ_LOCATION,
                squareName: `${P} Main`,
                timezone: 'America/New_York',
                enabled: true,
                locationId: location.id,
            },
            {
                connectionId: connection.id,
                squareLocationId: SQ_LOCATION_DISABLED,
                squareName: `${P} Disabled`,
                enabled: false,
                locationId: location.id,
            },
            {
                connectionId: connection.id,
                squareLocationId: SQ_LOCATION_UNMAPPED,
                squareName: `${P} Unmapped`,
                enabled: true,
                locationId: null,
            },
        ]);
        const variation = (
            squareVariationId: string,
            mapping: Partial<SquareVariationLink>,
        ) =>
            variationRepo.create({
                connectionId: connection.id,
                squareVariationId,
                squareItemId: `${squareVariationId}-item`,
                squareItemName: squareVariationId,
                squareVariationName: 'Large',
                menuItemSizeId: large.id,
                ...mapping,
            });
        await variationRepo.save([
            variation(VAR_PIE, { menuItemId: applePie.id }),
            variation(VAR_CHERRY, { menuItemId: cherryPie.id }),
            variation(VAR_UNMAPPED, { menuItemId: null, menuItemSizeId: null }),
            variation(VAR_DISABLED, { menuItemId: scone.id, enabled: false }),
        ]);
    });

    afterAll(async () => {
        // Every Square row cascades with its connection
        await connectionRepo.delete(connection.id);
        await menuItemRepo.delete({ businessId: business.id });
        await sizeRepo.delete({ businessId: business.id });
        await categoryRepo.delete({ businessId: business.id });
        await locationUtil.deleteLocations(P, [location]);
        await sizeRepo.manager.getRepository(Business).delete(business.id);
        await module.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        // Ingest runs without a request context (webhooks, import)
        requestContext.setContext({
            isOwner: undefined,
            userId: undefined,
            locations: undefined,
        });
        testCtx.addCleanupFunction(async () => {
            await issueRepo.delete({ connectionId: connection.id });
            await unresolvedRepo.delete({ connectionId: connection.id });
            await orderLinkRepo.delete({ connectionId: connection.id });
            await orderRepo.delete({
                locationId: location.id,
            });
        });
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await testCtx.executeCleanupFunctions();
    });

    describe('scope', () => {
        it.each([
            ['an in-store order', { fulfillments: [{ type: 'IN_STORE' }] }],
            ['an order without fulfillments', { fulfillments: undefined }],
            ['a draft', { state: 'DRAFT' }],
            ['a disabled location', { locationId: SQ_LOCATION_DISABLED }],
            ['an unknown location', { locationId: `${P}-sq-loc-unknown` }],
        ] as [string, Partial<Square.Order>][])(
            'creates nothing for %s',
            async (_label, overrides) => {
                const order = squareOrder(overrides);
                const result = await ingestService.ingest(connection, order);

                expect(result.outcome).toBe('skipped');
                expect(await linkFor(order.id!)).toBeNull();
                expect(await linesFor(order.id!)).toEqual([]);
                expect(
                    await orderRepo.count({
                        where: { locationId: location.id },
                    }),
                ).toBe(0);
            },
        );

        it('imports a draft once it is sent as open', async () => {
            const draft = squareOrder({ state: 'DRAFT', version: 1 });
            await ingestService.ingest(connection, draft);
            expect(await linkFor(draft.id!)).toBeNull();

            const result = await ingestService.ingest(connection, {
                ...draft,
                state: 'OPEN',
                version: 2,
            });

            expect(result.outcome).toBe('created');
            const link = await linkFor(draft.id!);
            expect(link?.squareVersion).toBe('2');
        });

        it('imports a completed order like an open one', async () => {
            const order = squareOrder({ state: 'COMPLETED' });
            const result = await ingestService.ingest(connection, order);

            expect(result.outcome).toBe('created');
            expect((await linkFor(order.id!))?.status).toBe('linked');
        });
    });

    describe('create', () => {
        it('imports the Square fields, the default category and the lines', async () => {
            const order = squareOrder({
                fulfillments: [pickup('2026-11-02T15:00:00Z')],
                lineItems: [
                    line('l-pie', VAR_PIE, '2'),
                    line('l-cherry', VAR_CHERRY, '1'),
                ],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            const petsiOrder = await loadOrder(result.orderId);
            expect(petsiOrder).toMatchObject({
                locationId: location.id,
                recipient: 'Jane Doe',
                phoneNumber: '555-0100',
                email: 'jane@example.com',
                fulfillmentType: 'pickup',
                deliveryAddress: null,
                isFrozen: false,
                status: 'ACTIVE',
                category: { id: squareCategory.id },
            });
            expect(petsiOrder.fulfillmentDate.toISOString()).toBe(
                '2026-11-02T15:00:00.000Z',
            );
            expect(items(petsiOrder)).toEqual([
                { menuItemId: applePie.id, quantity: 2 },
                { menuItemId: cherryPie.id, quantity: 1 },
            ]);

            const link = await linkFor(order.id!);
            const idOf = (menuItemId: number) =>
                petsiOrder.orderedItems.find(
                    (item) => item.menuItem.id === menuItemId,
                )!.id;
            expect(link).toMatchObject({
                orderId: petsiOrder.id,
                locationLinkId: mainLink.id,
                convertedFromPickup: false,
                destinationAddress: null,
                squareVersion: '1',
                lineMap: {
                    'l-pie': [idOf(applePie.id)],
                    'l-cherry': [idOf(cherryPie.id)],
                },
            });
        });

        it('imports a delivery order with the joined address', async () => {
            const order = squareOrder({
                fulfillments: [
                    {
                        type: 'DELIVERY',
                        deliveryDetails: {
                            deliverAt: '2026-11-03T15:00:00Z',
                            recipient: {
                                displayName: 'Jane Doe',
                                phoneNumber: '555-0100',
                                address: {
                                    addressLine1: '12 Main St',
                                    locality: 'Springfield',
                                    postalCode: '01101',
                                },
                            },
                        },
                    },
                ],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            expect(await loadOrder(result.orderId)).toMatchObject({
                fulfillmentType: 'delivery',
                deliveryAddress: '12 Main St, Springfield, 01101',
            });
        });

        it('turns unmapped and ad-hoc lines into pending lines and imports the rest', async () => {
            const order = squareOrder({
                lineItems: [
                    line('l-pie', VAR_PIE, '2'),
                    line('l-new', VAR_UNMAPPED, '3', 'Seasonal Pie'),
                    {
                        ...line('l-adhoc', undefined, '1', 'Custom'),
                        note: 'blue',
                    },
                ],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            expect(items(await loadOrder(result.orderId))).toEqual([
                { menuItemId: applePie.id, quantity: 2 },
            ]);
            expect(await linesFor(order.id!)).toMatchObject([
                {
                    squareLineUid: 'l-adhoc',
                    squareVariationId: null,
                    reason: 'ad_hoc',
                    quantity: 1,
                    note: 'blue',
                    status: 'pending',
                    orderId: result.orderId,
                    locationId: location.id,
                },
                {
                    squareLineUid: 'l-new',
                    squareVariationId: VAR_UNMAPPED,
                    squareItemName: 'Seasonal Pie',
                    reason: 'unmapped_variation',
                    quantity: 3,
                    status: 'pending',
                },
            ]);
        });

        it('leaves no order item and no unresolved line for a disabled variation', async () => {
            const order = squareOrder({
                lineItems: [
                    line('l-pie', VAR_PIE),
                    line('l-scone', VAR_DISABLED),
                ],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            expect(items(await loadOrder(result.orderId))).toEqual([
                { menuItemId: applePie.id, quantity: 1 },
            ]);
            expect(await linesFor(order.id!)).toEqual([]);
        });

        it('creates without a category when the connection has no default', async () => {
            const order = squareOrder({});
            const result = await ingestService.ingest(
                { ...connection, defaultOrderCategoryId: null },
                order,
            );
            if (result.outcome !== 'created') throw new Error(result.outcome);

            expect((await loadOrder(result.orderId)).category).toBeNull();
        });

        it("keeps two connections' orders apart for the same Square order, location and variation ids", async () => {
            const businessRepo = sizeRepo.manager.getRepository(Business);
            const otherBusiness = await seedBusiness(
                businessRepo,
                `${P}-other`,
            );
            const {
                locations: [otherLocation],
            } = await module
                .get(LocationTestUtil)
                .seedLocations(`${P}-other`, 1, otherBusiness);
            const otherSize = await sizeRepo.save({
                businessId: otherBusiness.id,
                name: `${P} Other Large`,
            });
            const otherPie = await menuItemRepo.save(
                menuItemRepo.create({
                    businessId: otherBusiness.id,
                    name: `${P} Other Apple Pie`,
                    type: MENU_ITEM_TYPES.SINGLE,
                    sizes: [otherSize],
                }),
            );
            const otherConnection = await module
                .get(SquareTestUtil)
                .seedConnection(P, otherBusiness);
            // LIFO: orders, connection (cascades its Square rows), catalog,
            // location, business
            testCtx.addCleanupFunction(async () => {
                await businessRepo.delete(otherBusiness.id);
            });
            testCtx.addCleanupFunction(async () => {
                await locationUtil.deleteLocations(P, [otherLocation]);
            });
            testCtx.addCleanupFunction(async () => {
                await menuItemRepo.delete(otherPie.id);
                await sizeRepo.delete(otherSize.id);
            });
            testCtx.addCleanupFunction(async () => {
                await connectionRepo.delete(otherConnection.id);
            });
            testCtx.addCleanupFunction(async () => {
                await orderRepo.delete({ locationId: otherLocation.id });
            });
            await locationLinkRepo.save({
                connectionId: otherConnection.id,
                squareLocationId: SQ_LOCATION,
                squareName: `${P} Other Main`,
                enabled: true,
                locationId: otherLocation.id,
            });
            await variationRepo.save(
                variationRepo.create({
                    connectionId: otherConnection.id,
                    squareVariationId: VAR_PIE,
                    squareItemId: `${VAR_PIE}-item`,
                    squareItemName: VAR_PIE,
                    squareVariationName: 'Large',
                    menuItemId: otherPie.id,
                    menuItemSizeId: otherSize.id,
                }),
            );

            const order = squareOrder({});
            const first = await ingestService.ingest(connection, order);
            const second = await ingestService.ingest(otherConnection, order);
            if (first.outcome !== 'created') throw new Error(first.outcome);
            if (second.outcome !== 'created') throw new Error(second.outcome);

            expect(second.orderId).not.toBe(first.orderId);
            const firstOrder = await loadOrder(first.orderId);
            const secondOrder = await loadOrder(second.orderId);
            expect(firstOrder.locationId).toBe(location.id);
            expect(items(firstOrder)).toEqual([
                { menuItemId: applePie.id, quantity: 2 },
            ]);
            expect(secondOrder.locationId).toBe(otherLocation.id);
            expect(items(secondOrder)).toEqual([
                { menuItemId: otherPie.id, quantity: 2 },
            ]);
            const links = await orderLinkRepo.find({
                where: { squareOrderId: order.id! },
                order: { id: 'ASC' },
            });
            expect(
                links.map((l) => ({
                    connectionId: l.connectionId,
                    orderId: l.orderId,
                })),
            ).toEqual([
                { connectionId: connection.id, orderId: first.orderId },
                { connectionId: otherConnection.id, orderId: second.orderId },
            ]);
        });
    });

    describe('order lifecycle across Square updates', () => {
        const squareOrderId = `${P}-lifecycle`;
        let orderId: number;

        // These tests share one order; cleanup runs at the end of the chain.
        beforeEach(() => {
            testCtx = new DatabaseTestContext();
        });

        afterAll(async () => {
            await issueRepo.delete({ connectionId: connection.id });
            await unresolvedRepo.delete({ connectionId: connection.id });
            await orderLinkRepo.delete({ connectionId: connection.id });
            await orderRepo.delete({
                locationId: location.id,
            });
        });

        it('imports version 1', async () => {
            const result = await ingestService.ingest(
                connection,
                squareOrder({
                    id: squareOrderId,
                    version: 1,
                    lineItems: [
                        line('l-pie', VAR_PIE, '1'),
                        line('l-cherry', VAR_CHERRY, '1'),
                        line('l-new', VAR_UNMAPPED, '1'),
                    ],
                }),
            );
            if (result.outcome !== 'created') throw new Error(result.outcome);
            orderId = result.orderId;
        });

        it('keeps staff edits: an added line and a changed category', async () => {
            await asStaff(async () => {
                const order = await loadOrder(orderId);
                await orderService.update(
                    orderId,
                    withAddedItems(order, {
                        categoryId: otherCategory.id,
                        orderedItems: [
                            plainToInstance(OrderMenuItemRowDto, {
                                menuItemId: scone.id,
                                sizeId: large.id,
                                quantity: 4,
                            }),
                        ],
                    }),
                );
            });
            expect(items(await loadOrder(orderId))).toHaveLength(3);
        });

        it('applies version 2: changed, removed and added Square lines', async () => {
            const result = await ingestService.ingest(
                connection,
                squareOrder({
                    id: squareOrderId,
                    version: 2,
                    fulfillments: [pickup('2026-11-04T15:00:00Z')],
                    lineItems: [
                        line('l-pie', VAR_PIE, '5'),
                        line('l-new', VAR_UNMAPPED, '2'),
                        line('l-adhoc', undefined, '1'),
                    ],
                }),
            );
            expect(result).toEqual({ outcome: 'updated', orderId });

            const order = await loadOrder(orderId);
            expect(items(order)).toEqual(
                [
                    { menuItemId: applePie.id, quantity: 5 },
                    { menuItemId: scone.id, quantity: 4 },
                ].sort((a, b) => a.menuItemId - b.menuItemId),
            );
            expect(order.fulfillmentDate.toISOString()).toBe(
                '2026-11-04T15:00:00.000Z',
            );
            // category is Petsi-owned after create
            expect(order.category?.id).toBe(otherCategory.id);

            const link = await linkFor(squareOrderId);
            const pieItem = order.orderedItems.find(
                (item) => item.menuItem.id === applePie.id,
            )!;
            expect(link?.squareVersion).toBe('2');
            expect(link?.lineMap).toEqual({ 'l-pie': [pieItem.id] });

            const lines = await linesFor(squareOrderId);
            expect(
                lines.map((l) => [l.squareLineUid, l.quantity, l.status]),
            ).toEqual([
                ['l-adhoc', 1, 'pending'],
                ['l-new', 2, 'pending'],
            ]);
        });

        it('ignores a repeated or older version', async () => {
            const updateSpy = jest.spyOn(orderService, 'update');
            const before = await loadOrder(orderId);

            for (const version of [2, 1]) {
                const result = await ingestService.ingest(
                    connection,
                    squareOrder({
                        id: squareOrderId,
                        version,
                        lineItems: [line('l-cherry', VAR_CHERRY, '9')],
                    }),
                );
                expect(result).toEqual({ outcome: 'stale' });
            }

            expect(updateSpy).not.toHaveBeenCalled();
            expect(items(await loadOrder(orderId))).toEqual(items(before));
            expect((await linkFor(squareOrderId))?.squareVersion).toBe('2');
            expect(await linesFor(squareOrderId)).toHaveLength(2);
        });

        it('resolves a pending line once its variation is placed', async () => {
            await variationRepo.update(
                {
                    connectionId: connection.id,
                    squareVariationId: VAR_UNMAPPED,
                },
                { menuItemId: cherryPie.id, menuItemSizeId: large.id },
            );
            try {
                await ingestService.ingest(
                    connection,
                    squareOrder({
                        id: squareOrderId,
                        version: 3,
                        lineItems: [
                            line('l-pie', VAR_PIE, '5'),
                            line('l-new', VAR_UNMAPPED, '2'),
                        ],
                    }),
                );
            } finally {
                await variationRepo.update(
                    {
                        connectionId: connection.id,
                        squareVariationId: VAR_UNMAPPED,
                    },
                    { menuItemId: null, menuItemSizeId: null },
                );
            }

            expect(items(await loadOrder(orderId))).toContainEqual({
                menuItemId: cherryPie.id,
                quantity: 2,
            });
            // l-new now placed → resolved; l-adhoc gone from Square → removed
            expect(
                (await linesFor(squareOrderId)).map((l) => [
                    l.squareLineUid,
                    l.status,
                ]),
            ).toEqual([['l-new', 'resolved']]);
        });
    });

    describe('ownership and detach', () => {
        const squareOrderId = `${P}-owned`;
        let orderId: number;

        // These tests share one order; cleanup runs at the end of the chain.
        beforeEach(() => {
            testCtx = new DatabaseTestContext();
        });

        afterAll(async () => {
            await unresolvedRepo.delete({ connectionId: connection.id });
            await orderLinkRepo.delete({ connectionId: connection.id });
            await orderRepo.delete({
                locationId: location.id,
            });
        });

        /** A weekly schedule starting tomorrow. */
        const weeklySchedule = () => {
            const startDate = new Date();
            startDate.setDate(startDate.getDate() + 1);
            startDate.setHours(12, 0, 0, 0);
            return plainToInstance(RecurringOrderScheduleDto, {
                frequency: 'WEEKLY',
                interval: 1,
                daysOfWeek: [startDate.getDay()],
                startDate,
            });
        };

        const pieItemOf = (order: Order) =>
            order.orderedItems.find(
                (item) => item.menuItem.id === applePie.id,
            )!;

        /** The staff update's validation error tree. */
        const rejectedUpdate = async (dto: OrderDto) => {
            const err: unknown = await asStaff(() =>
                orderService.update(orderId, dto),
            ).catch((e: unknown) => e);
            expect(err).toBeInstanceOf(ValidationException);
            return (err as ValidationException).errors;
        };

        it('imports the order', async () => {
            const result = await ingestService.ingest(
                connection,
                squareOrder({
                    id: squareOrderId,
                    version: 1,
                    lineItems: [
                        line('l-pie', VAR_PIE, '2'),
                        line('l-new', VAR_UNMAPPED, '1'),
                    ],
                }),
            );
            if (result.outcome !== 'created') throw new Error(result.outcome);
            orderId = result.orderId;
        });

        it('rejects staff edits to Square-owned fields and lines', async () => {
            const before = await loadOrder(orderId);
            const pie = pieItemOf(before);
            const staffLine = before.orderedItems.find(
                (item) => item.id !== pie.id,
            );

            expectValidationErrorPayload(
                await rejectedUpdate(
                    withAddedItems(before, {
                        recipient: 'Someone Else',
                        phoneNumber: '555-9999',
                    }),
                ),
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'recipient',
                    'phoneNumber',
                ]),
            );
            expectValidationErrorPayload(
                await rejectedUpdate(orderToDto(before, { orderedItems: [] })),
                [],
                createValidationErrorPayload(
                    'IMMUTABLE_FIELD',
                    [pie.id],
                    ['orderedItems'],
                ),
            );
            expectValidationErrorPayload(
                await rejectedUpdate(
                    orderToDto(before, {
                        orderedItems: [
                            orderMenuItemToRowDto(pie, {
                                quantity: 7,
                            }),
                            ...(staffLine
                                ? [orderMenuItemToRowDto(staffLine)]
                                : []),
                        ],
                    }),
                ),
                [{ prop: 'orderedItems', index: 0 }],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'quantity',
                ]),
            );
            // Nor through a revert (items have no write routes of their own)
            await expect(
                asStaff(() => orderService.revertToRevision(orderId, 1)),
            ).rejects.toBeInstanceOf(ValidationException);

            const after = await loadOrder(orderId);
            expect(after.recipient).toBe('Jane Doe');
            expect(items(after)).toEqual(items(before));
        });

        it('accepts an echo of the Square-owned fields and lines', async () => {
            const before = await loadOrder(orderId);
            const result = await asStaff(() =>
                orderService.update(orderId, orderToDto(before)),
            );
            expect(result.version).toBe(before.version + 1);
        });

        it('accepts Petsi-owned edits: category, freeze, note and a staff line', async () => {
            await asStaff(async () => {
                await orderService.update(
                    orderId,
                    withAddedItems(await loadOrder(orderId), {
                        categoryId: otherCategory.id,
                        isFrozen: true,
                        note: 'internal note',
                        orderedItems: [
                            plainToInstance(OrderMenuItemRowDto, {
                                menuItemId: scone.id,
                                sizeId: large.id,
                                quantity: 4,
                            }),
                        ],
                    }),
                );
                await orderService.update(
                    orderId,
                    withAddedItems(await loadOrder(orderId), {
                        isFrozen: false,
                    }),
                );
            });
            const order = await loadOrder(orderId);
            expect(order.category?.id).toBe(otherCategory.id);
            expect(order.note).toBe('internal note');
            expect(order.isFrozen).toBe(false);
            expect(items(order)).toContainEqual({
                menuItemId: scone.id,
                quantity: 4,
            });
        });

        it('keeps staff lines and Petsi fields across a Square update', async () => {
            const result = await ingestService.ingest(
                connection,
                squareOrder({
                    id: squareOrderId,
                    version: 2,
                    fulfillments: [pickup('2026-11-05T15:00:00Z')],
                    lineItems: [
                        line('l-pie', VAR_PIE, '3'),
                        line('l-new', VAR_UNMAPPED, '1'),
                    ],
                }),
            );
            expect(result).toEqual({ outcome: 'updated', orderId });

            const order = await loadOrder(orderId);
            expect(items(order)).toEqual(
                [
                    { menuItemId: applePie.id, quantity: 3 },
                    { menuItemId: scone.id, quantity: 4 },
                ].sort((a, b) => a.menuItemId - b.menuItemId),
            );
            expect(order.fulfillmentDate.toISOString()).toBe(
                '2026-11-05T15:00:00.000Z',
            );
            expect(order.category?.id).toBe(otherCategory.id);
            expect(order.note).toBe('internal note');
        });

        it('rejects a recurrence schedule on a linked order', async () => {
            const before = await loadOrder(orderId);
            expectValidationErrorPayload(
                await rejectedUpdate(
                    orderToDto(before, {
                        recurrenceSchedule: weeklySchedule(),
                    }),
                ),
                [],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'recurrenceSchedule',
                ]),
            );
            const after = await loadOrder(orderId);
            expect(after.recurrenceSchedule).toBeNull();
            expect(after.occurrenceType).toBeNull();
            expect(after.version).toBe(before.version);
        });

        it('404s a detach from another location', async () => {
            await expect(
                asStaff(() => detachService.detach(9_999_999, orderId)),
            ).rejects.toBeInstanceOf(NotFoundException);
            expect((await linkFor(squareOrderId))?.status).toBe('linked');
        });

        it('detach dismisses pending lines and unlocks the order', async () => {
            await asStaff(() => detachService.detach(location.id, orderId));

            const link = await linkFor(squareOrderId);
            expect(link?.status).toBe('detached');
            expect(link?.lineMap).toEqual({});
            expect(
                (await linesFor(squareOrderId)).map((l) => [
                    l.squareLineUid,
                    l.status,
                ]),
            ).toEqual([['l-new', 'dismissed']]);

            // Still shown as from Square, but unlocked
            expect(
                await asStaff(() =>
                    orderController.findOneOrderResponse(orderId),
                ),
            ).toMatchObject({
                squareLinked: false,
                squareSource: {
                    squareLocationName: `${P} Main`,
                    convertedFromPickup: false,
                },
            });

            // Square-owned fields and lines are now editable
            const before = await loadOrder(orderId);
            const pie = pieItemOf(before);
            await asStaff(() =>
                orderService.update(
                    orderId,
                    orderToDto(before, {
                        recipient: 'Phone Change',
                        orderedItems: before.orderedItems
                            .filter((item) => item.id !== pie.id)
                            .map((item) => orderMenuItemToRowDto(item)),
                    }),
                ),
            );
            const after = await loadOrder(orderId);
            expect(after.recipient).toBe('Phone Change');
            expect(items(after)).toEqual([
                { menuItemId: scone.id, quantity: 4 },
            ]);
        });

        it('ignores later Square updates', async () => {
            const updateSpy = jest.spyOn(orderService, 'update');
            const result = await ingestService.ingest(
                connection,
                squareOrder({
                    id: squareOrderId,
                    version: 3,
                    lineItems: [
                        line('l-pie', VAR_PIE, '9'),
                        line('l-adhoc', undefined, '1'),
                    ],
                }),
            );
            expect(result).toEqual({ outcome: 'skipped', reason: 'detached' });
            expect(updateSpy).not.toHaveBeenCalled();

            const order = await loadOrder(orderId);
            expect(order.recipient).toBe('Phone Change');
            expect(items(order)).toEqual([
                { menuItemId: scone.id, quantity: 4 },
            ]);
            expect(
                (await linesFor(squareOrderId)).map((l) => l.squareLineUid),
            ).toEqual(['l-new']);
            expect((await linkFor(squareOrderId))?.squareVersion).toBe('2');
        });

        it('detaching again is a no-op', async () => {
            await asStaff(() => detachService.detach(location.id, orderId));
            expect((await linkFor(squareOrderId))?.status).toBe('detached');
        });

        it('accepts a recurrence schedule on a detached order', async () => {
            const schedule = weeklySchedule();
            await asStaff(async () =>
                orderService.update(
                    orderId,
                    orderToDto(await loadOrder(orderId), {
                        recurrenceSchedule: schedule,
                    }),
                ),
            );
            const order = await loadOrder(orderId);
            expect(order.occurrenceType).toBe(OCCURRENCE_TYPES.TEMPLATE);
            expect(order.recurrenceDate?.getTime()).toBe(
                schedule.startDate.getTime(),
            );
        });
    });

    describe('boxes and modifier modes', () => {
        const VAR_BOX = `${P}-var-box`;
        const VAR_SCONE = `${P}-var-scone`;
        const VAR_PLATTER = `${P}-var-platter`;
        const MOD_CHOC_1 = `${P}-mod-choc-1`;
        const MOD_CHOC_2 = `${P}-mod-choc-2`;
        const MOD_OAT = `${P}-mod-oat`;
        const MOD_LEMON = `${P}-mod-lemon`;
        const MOD_SHOT = `${P}-mod-shot`;
        const MOD_UNMAPPED = `${P}-mod-unmapped`;

        let modifierRepo: Repository<SquareModifierLink>;
        let each: MenuItemSize;
        let boxSize: MenuItemSize;
        let platterSize: MenuItemSize;
        let chocChip: MenuItem;
        let oatmeal: MenuItem;
        let lemonScone: MenuItem;
        let boxOf6: MenuItem;
        let platter: MenuItem;

        const withModifiers = (
            uid: string,
            catalogObjectId: string,
            quantity: string,
            mods: [string, string?][],
        ): Square.OrderLineItem => ({
            ...line(uid, catalogObjectId, quantity),
            modifiers: mods.map(([id, modQuantity], i) => ({
                uid: `${uid}-m${i}`,
                catalogObjectId: id,
                name: id,
                quantity: modQuantity ?? '1',
            })),
        });

        const loadWithContents = (id: number) =>
            orderRepo.findOneOrFail({
                where: { id },
                relations: [
                    'orderedItems',
                    'orderedItems.menuItem',
                    'orderedItems.containerOrderMenuItems',
                    'orderedItems.containerOrderMenuItems.containedMenuItem',
                ],
            });

        const contentsOf = (order: Order, menuItemId: number) =>
            order.orderedItems
                .find((item) => item.menuItem.id === menuItemId)!
                .containerOrderMenuItems!.map((c) => ({
                    menuItemId: c.containedMenuItem.id,
                    quantity: c.quantity,
                }))
                .sort((a, b) => a.menuItemId - b.menuItemId);

        const singles = (names: string[]) =>
            menuItemRepo.save(
                names.map((name) =>
                    menuItemRepo.create({
                        businessId: business.id,
                        name: `${P} ${name}`,
                        type: MENU_ITEM_TYPES.SINGLE,
                        sizes: [each],
                    }),
                ),
            );

        const contents = (
            parentSize: MenuItemSize,
            entries: [MenuItem, number][],
        ) =>
            entries.map(([item, quantity]) => ({
                parentItemSize: parentSize,
                containedMenuItem: item,
                containedItemSize: each,
                quantity,
            }));

        beforeAll(async () => {
            modifierRepo = module.get(getRepositoryToken(SquareModifierLink));
            [each, boxSize, platterSize] = await sizeRepo.save(
                ['Each', 'Box', 'Platter'].map((name) => ({
                    businessId: business.id,
                    name: `${P} ${name}`,
                })),
            );
            [chocChip, oatmeal, lemonScone] = await singles([
                'Chocolate Chip',
                'Oatmeal',
                'Lemon Scone',
            ]);
            [boxOf6, platter] = await menuItemRepo.save([
                menuItemRepo.create({
                    businessId: business.id,
                    name: `${P} Box of 6 Cookies`,
                    type: MENU_ITEM_TYPES.CONTAINER,
                    variableMaxAmount: 6,
                    sizes: [boxSize],
                    containerMenuItems: contents(boxSize, [
                        [chocChip, 1],
                        [oatmeal, 1],
                    ]),
                }),
                menuItemRepo.create({
                    businessId: business.id,
                    name: `${P} Pastry Platter`,
                    type: MENU_ITEM_TYPES.CONTAINER,
                    variableMaxAmount: null,
                    sizes: [platterSize],
                    containerMenuItems: contents(platterSize, [
                        [chocChip, 3],
                        [lemonScone, 2],
                    ]),
                }),
            ]);

            await variationRepo.save(
                [
                    {
                        squareVariationId: VAR_BOX,
                        menuItemId: boxOf6.id,
                        menuItemSizeId: boxSize.id,
                        modifierMode: 'container_contents' as const,
                    },
                    {
                        squareVariationId: VAR_SCONE,
                        menuItemId: null,
                        menuItemSizeId: null,
                        modifierMode: 'modifier_is_item' as const,
                    },
                    {
                        squareVariationId: VAR_PLATTER,
                        menuItemId: platter.id,
                        menuItemSizeId: platterSize.id,
                    },
                ].map((mapping) =>
                    variationRepo.create({
                        connectionId: connection.id,
                        squareItemId: `${mapping.squareVariationId}-item`,
                        squareItemName: mapping.squareVariationId,
                        squareVariationName: '',
                        ...mapping,
                    }),
                ),
            );

            const modifier = (
                squareModifierId: string,
                mapping: Partial<SquareModifierLink>,
            ) =>
                modifierRepo.create({
                    connectionId: connection.id,
                    squareModifierId,
                    squareModifierListId: `${squareModifierId}-list`,
                    squareModifierListName: 'Flavor',
                    squareModifierName: squareModifierId,
                    menuItemSizeId: each.id,
                    ...mapping,
                });
            await modifierRepo.save([
                modifier(MOD_CHOC_1, { menuItemId: chocChip.id }),
                modifier(MOD_CHOC_2, { menuItemId: chocChip.id }),
                modifier(MOD_OAT, { menuItemId: oatmeal.id }),
                modifier(MOD_LEMON, { menuItemId: lemonScone.id }),
                modifier(MOD_SHOT, {
                    kind: 'ignore',
                    menuItemId: null,
                    menuItemSizeId: null,
                }),
                modifier(MOD_UNMAPPED, {
                    menuItemId: null,
                    menuItemSizeId: null,
                }),
            ]);
        });

        afterAll(async () => {
            await modifierRepo.delete({ connectionId: connection.id });
        });

        it('imports a valid box as one container item with merged counts', async () => {
            const order = squareOrder({
                lineItems: [
                    withModifiers('l-box', VAR_BOX, '2', [
                        [MOD_CHOC_1, '2'],
                        [MOD_CHOC_2],
                        [MOD_OAT, '3'],
                        [MOD_SHOT],
                    ]),
                ],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            const petsiOrder = await loadWithContents(result.orderId);
            expect(items(petsiOrder)).toEqual([
                { menuItemId: boxOf6.id, quantity: 2 },
            ]);
            expect(contentsOf(petsiOrder, boxOf6.id)).toEqual([
                { menuItemId: chocChip.id, quantity: 3 },
                { menuItemId: oatmeal.id, quantity: 3 },
            ]);
            expect(await linesFor(order.id!)).toEqual([]);
            expect((await linkFor(order.id!))?.lineMap).toEqual({
                'l-box': [petsiOrder.orderedItems[0].id],
            });
        });

        it.each([
            [
                'under count',
                [
                    [MOD_CHOC_1, '2'],
                    [MOD_OAT, '3'],
                ],
            ],
            [
                'over count',
                [
                    [MOD_CHOC_1, '4'],
                    [MOD_OAT, '3'],
                ],
            ],
            [
                'with a disallowed flavor',
                [
                    [MOD_CHOC_1, '3'],
                    [MOD_LEMON, '3'],
                ],
            ],
        ] as [string, [string, string][]][])(
            'makes a box %s a pending container_invalid line and imports the rest',
            async (_label, mods) => {
                const order = squareOrder({
                    lineItems: [
                        line('l-pie', VAR_PIE, '1'),
                        withModifiers('l-box', VAR_BOX, '1', mods),
                    ],
                });
                const result = await ingestService.ingest(connection, order);
                if (result.outcome !== 'created') {
                    throw new Error(result.outcome);
                }

                expect(items(await loadOrder(result.orderId))).toEqual([
                    { menuItemId: applePie.id, quantity: 1 },
                ]);
                expect(await linesFor(order.id!)).toMatchObject([
                    {
                        squareLineUid: 'l-box',
                        squareVariationId: VAR_BOX,
                        reason: 'container_invalid',
                        status: 'pending',
                        quantity: 1,
                    },
                ]);
            },
        );

        it('imports modifier products past an ignored add-on; an unmapped modifier leaves its line pending', async () => {
            const order = squareOrder({
                lineItems: [
                    withModifiers('l-scone', VAR_SCONE, '2', [
                        [MOD_LEMON, '2'],
                        [MOD_OAT],
                        [MOD_SHOT],
                    ]),
                    withModifiers('l-scone-2', VAR_SCONE, '1', [
                        [MOD_CHOC_1],
                        [MOD_UNMAPPED],
                    ]),
                ],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            const petsiOrder = await loadOrder(result.orderId);
            expect(items(petsiOrder)).toEqual(
                [
                    { menuItemId: lemonScone.id, quantity: 4 },
                    { menuItemId: oatmeal.id, quantity: 2 },
                ].sort((a, b) => a.menuItemId - b.menuItemId),
            );
            expect(
                (await linkFor(order.id!))?.lineMap['l-scone'].sort(),
            ).toEqual(petsiOrder.orderedItems.map((item) => item.id).sort());
            expect(await linesFor(order.id!)).toMatchObject([
                {
                    squareLineUid: 'l-scone-2',
                    reason: 'unmapped_modifier',
                    status: 'pending',
                },
            ]);
        });

        it('imports a fixed container with its defined contents', async () => {
            const order = squareOrder({
                lineItems: [line('l-platter', VAR_PLATTER, '1')],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            const petsiOrder = await loadWithContents(result.orderId);
            expect(contentsOf(petsiOrder, platter.id)).toEqual(
                [
                    { menuItemId: chocChip.id, quantity: 3 },
                    { menuItemId: lemonScone.id, quantity: 2 },
                ].sort((a, b) => a.menuItemId - b.menuItemId),
            );
        });

        it('replaces a box’s contents and a modifier line’s products on a Square update', async () => {
            const squareOrderId = `${P}-box-update`;
            const v1 = squareOrder({
                id: squareOrderId,
                version: 1,
                lineItems: [
                    withModifiers('l-box', VAR_BOX, '1', [
                        [MOD_CHOC_1, '3'],
                        [MOD_OAT, '3'],
                    ]),
                    withModifiers('l-scone', VAR_SCONE, '1', [[MOD_LEMON]]),
                ],
            });
            const created = await ingestService.ingest(connection, v1);
            if (created.outcome !== 'created') {
                throw new Error(created.outcome);
            }
            const boxItemId = (
                await loadOrder(created.orderId)
            ).orderedItems.find((item) => item.menuItem.id === boxOf6.id)!.id;

            const updated = await ingestService.ingest(connection, {
                ...v1,
                version: 2,
                lineItems: [
                    withModifiers('l-box', VAR_BOX, '1', [
                        [MOD_CHOC_1, '1'],
                        [MOD_CHOC_2, '5'],
                    ]),
                    withModifiers('l-scone', VAR_SCONE, '1', [
                        [MOD_LEMON, '2'],
                        [MOD_OAT],
                    ]),
                ],
            });
            expect(updated).toEqual({
                outcome: 'updated',
                orderId: created.orderId,
            });

            const order = await loadWithContents(created.orderId);
            const box = order.orderedItems.find(
                (item) => item.menuItem.id === boxOf6.id,
            )!;
            // Changed in place, not recreated
            expect(box.id).toBe(boxItemId);
            expect(contentsOf(order, boxOf6.id)).toEqual([
                { menuItemId: chocChip.id, quantity: 6 },
            ]);
            expect(items(order)).toEqual(
                [
                    { menuItemId: boxOf6.id, quantity: 1 },
                    { menuItemId: lemonScone.id, quantity: 2 },
                    { menuItemId: oatmeal.id, quantity: 1 },
                ].sort((a, b) => a.menuItemId - b.menuItemId),
            );
            const lineMap = (await linkFor(squareOrderId))!.lineMap;
            expect(lineMap['l-box']).toEqual([boxItemId]);
            expect(lineMap['l-scone']).toHaveLength(2);
        });
    });

    describe('order responses', () => {
        it('carry pending lines and both flags', async () => {
            const order = squareOrder({
                lineItems: [
                    line('l-pie', VAR_PIE),
                    line('l-new', VAR_UNMAPPED, '2', 'Seasonal Pie'),
                ],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);

            const response = await asStaff(() =>
                orderController.findOneOrderResponse(result.orderId),
            );
            expect(response).toMatchObject({
                squareLinked: true,
                squareSource: {
                    squareLocationName: `${P} Main`,
                    convertedFromPickup: false,
                },
                hasUnresolvedSquareLines: true,
                unresolvedSquareLines: [
                    {
                        squareLineUid: 'l-new',
                        squareVariationId: VAR_UNMAPPED,
                        squareItemName: 'Seasonal Pie',
                        reason: 'unmapped_variation',
                        quantity: 2,
                    },
                ],
            });

            const list = await asStaff(() =>
                orderController.findAllOrderResponses(
                    undefined,
                    100,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    [`category=${squareCategory.id}`],
                ),
            );
            expect(
                list.items.find((item) => item.id === result.orderId),
            ).toMatchObject({
                squareLinked: true,
                squareSource: { squareLocationName: `${P} Main` },
                hasUnresolvedSquareLines: true,
            });
        });

        it('are false, empty and without a source for an order not from Square', async () => {
            const created = await asStaff(() =>
                orderService.create(
                    newOrderDto({
                        recipient: `${P} walk-in`,
                        fulfillmentDate: new Date('2026-11-05T15:00:00Z'),
                        fulfillmentType: 'pickup',
                        categoryId: otherCategory.id,
                        locationId: location.id,
                        orderedItems: [],
                    }),
                ),
            );

            const response = await asStaff(() =>
                orderController.findOneOrderResponse(created.id),
            );
            expect(response).toMatchObject({
                squareLinked: false,
                squareSource: null,
                hasUnresolvedSquareLines: false,
                unresolvedSquareLines: [],
            });
        });
    });

    describe('order issues', () => {
        /** Square sends a phone and email but no name: Petsi requires a recipient. */
        const noName = (): Square.Fulfillment => ({
            type: 'PICKUP',
            pickupDetails: {
                pickupAt: '2026-11-02T15:00:00Z',
                recipient: {
                    phoneNumber: '555-0199',
                    emailAddress: 'secret@example.com',
                },
            },
        });
        // Fake card data, so the spec can check it never reaches an issue
        const tenders: Square.Tender[] = [
            {
                type: 'CARD',
                cardDetails: { card: { last4: '4242', bin: '411111' } },
            },
        ];

        const issueFor = (squareOrderId: string) =>
            issueRepo.findOne({
                where: { connectionId: connection.id, squareOrderId },
            });

        it('records a rejected order as an open issue with no order', async () => {
            const order = squareOrder({ fulfillments: [noName()], tenders });

            const result = await ingestService.ingest(connection, order);

            expect(result).toMatchObject({
                outcome: 'rejected',
                reason: 'validation_failed',
            });
            const issue = await issueFor(order.id!);
            expect(issue).toMatchObject({
                status: 'open',
                reason: 'validation_failed',
                squareLocationId: SQ_LOCATION,
                locationId: location.id,
                orderId: null,
                squareVersion: '1',
                detail: {
                    validationErrors: {
                        errorPayload: expect.arrayContaining([
                            expect.objectContaining({
                                fields: ['recipient'],
                            }),
                        ]) as unknown,
                    },
                },
            });
            expect(issue!.lastAttemptAt).toBeInstanceOf(Date);
            // Codes, ids and field names only: no Square body, contact or card
            const detail = JSON.stringify(issue!.detail);
            for (const leaked of ['555-0199', 'secret@', '4242', '411111']) {
                expect(detail).not.toContain(leaked);
            }
            expect(await linkFor(order.id!)).toBeNull();
            expect(
                await orderRepo.count({
                    where: { locationId: location.id },
                }),
            ).toBe(0);
        });

        it('records an OrderService rejection the same way', async () => {
            // A mapping the order validator rejects: a size the item lacks
            const small = await sizeRepo.save({
                businessId: business.id,
                name: `${P} Small`,
            });
            const badSize = await variationRepo.save(
                variationRepo.create({
                    connectionId: connection.id,
                    squareVariationId: `${P}-var-bad-size`,
                    squareItemId: `${P}-var-bad-size-item`,
                    squareItemName: 'Apple Pie',
                    squareVariationName: 'Small',
                    menuItemId: applePie.id,
                    menuItemSizeId: small.id,
                }),
            );
            testCtx.addCleanupFunction(async () => {
                await variationRepo.delete(badSize.id);
                await sizeRepo.delete(small.id);
            });
            const create = jest.spyOn(orderService, 'create');
            const order = squareOrder({
                lineItems: [line('l-small', badSize.squareVariationId)],
            });

            const result = await ingestService.ingest(connection, order);

            expect(create).toHaveBeenCalled();
            expect(result).toMatchObject({
                outcome: 'rejected',
                reason: 'validation_failed',
            });
            expect(await issueFor(order.id!)).toMatchObject({
                status: 'open',
                orderId: null,
                detail: { validationErrors: expect.any(Object) as unknown },
            });
            expect(await linkFor(order.id!)).toBeNull();
            expect(await linesFor(order.id!)).toEqual([]);
        });

        it('creates the order and resolves the issue on a fixing update', async () => {
            const order = squareOrder({ fulfillments: [noName()] });
            await ingestService.ingest(connection, order);

            const result = await ingestService.ingest(connection, {
                ...order,
                version: 2,
                fulfillments: [pickup()],
            });

            if (result.outcome !== 'created') throw new Error(result.outcome);
            expect(await issueFor(order.id!)).toMatchObject({
                status: 'resolved',
                orderId: result.orderId,
                squareVersion: '2',
            });
        });

        it('keeps an imported order unchanged when Petsi rejects its update', async () => {
            const order = squareOrder({});
            const created = await ingestService.ingest(connection, order);
            if (created.outcome !== 'created') throw new Error();

            const result = await ingestService.ingest(connection, {
                ...order,
                version: 2,
                fulfillments: [noName()],
                lineItems: [line('l-pie', VAR_PIE, '5', 'Apple Pie')],
            });

            expect(result.outcome).toBe('rejected');
            expect(await issueFor(order.id!)).toMatchObject({
                status: 'open',
                orderId: created.orderId,
                locationId: location.id,
                squareVersion: '2',
            });
            const saved = await loadOrder(created.orderId);
            expect(saved.recipient).toBe('Jane Doe');
            expect(items(saved)).toEqual([
                { menuItemId: applePie.id, quantity: 2 },
            ]);
            // The link keeps the last imported version, so version 2 retries
            expect((await linkFor(order.id!))?.squareVersion).toBe('1');
        });

        it('records an in-scope order at an unmapped location as location_unmapped', async () => {
            const order = squareOrder({ locationId: SQ_LOCATION_UNMAPPED });

            const result = await ingestService.ingest(connection, order);

            expect(result).toMatchObject({
                outcome: 'rejected',
                reason: 'location_unmapped',
            });
            expect(await issueFor(order.id!)).toMatchObject({
                status: 'open',
                reason: 'location_unmapped',
                squareLocationId: SQ_LOCATION_UNMAPPED,
                locationId: null,
                detail: null,
            });
            expect(await linkFor(order.id!)).toBeNull();
            expect(
                await orderRepo.count({
                    where: { locationId: location.id },
                }),
            ).toBe(0);
        });

        it('skips an out-of-scope order at an unmapped location without an issue', async () => {
            const order = squareOrder({
                locationId: SQ_LOCATION_UNMAPPED,
                fulfillments: [{ type: 'IN_STORE' }],
            });

            const result = await ingestService.ingest(connection, order);

            expect(result.outcome).toBe('skipped');
            expect(await issueFor(order.id!)).toBeNull();
        });

        it('keeps a dismissed issue dismissed when the order is rejected again', async () => {
            const order = squareOrder({ fulfillments: [noName()] });
            await ingestService.ingest(connection, order);
            await issueRepo.update(
                { connectionId: connection.id, squareOrderId: order.id! },
                { status: 'dismissed' },
            );

            await ingestService.ingest(connection, { ...order, version: 2 });

            expect(await issueFor(order.id!)).toMatchObject({
                status: 'dismissed',
                squareVersion: '2',
            });
        });
    });

    describe('version retry', () => {
        /** Imports a two-pie order at version 1. */
        const importPies = async () => {
            const order = squareOrder({
                version: 1,
                lineItems: [line('l-pie', VAR_PIE, '2')],
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);
            return { order, orderId: result.orderId };
        };

        /** A staff member adding one `menuItem`, as its own full PUT. */
        const staffAdds = async (
            update: OrderService['update'],
            orderId: number,
            menuItem: MenuItem,
        ) => {
            const stored = await loadOrder(orderId);
            await update(
                orderId,
                withAddedItems(stored, {
                    orderedItems: [
                        {
                            menuItemId: menuItem.id,
                            sizeId: large.id,
                            quantity: 1,
                        },
                    ],
                }),
            );
        };

        /**
         * The next `OrderService.update` calls (one per item) first let a
         * staff write adding that item land, so the call's loaded version is
         * stale.
         */
        const staffWritesBeforeNextUpdates = (
            orderId: number,
            added: MenuItem[],
        ) => {
            // captured before spying, so staff writes bypass the spy
            const original = orderService.update.bind(
                orderService,
            ) as OrderService['update'];
            const spy = jest.spyOn(orderService, 'update');
            for (const menuItem of added) {
                spy.mockImplementationOnce(async (id, dto) => {
                    await staffAdds(original, orderId, menuItem);
                    return original(id, dto);
                });
            }
            return spy;
        };

        it('updates with the loaded version and bumps it', async () => {
            const { order, orderId } = await importPies();
            expect((await loadOrder(orderId)).version).toBe(1);

            const result = await ingestService.ingest(connection, {
                ...order,
                version: 2,
                lineItems: [line('l-pie', VAR_PIE, '3')],
            });

            expect(result).toEqual({ outcome: 'updated', orderId });
            const after = await loadOrder(orderId);
            expect(after.version).toBe(2);
            expect(items(after)).toEqual([
                { menuItemId: applePie.id, quantity: 3 },
            ]);
        });

        it('cancels with the loaded version and bumps it', async () => {
            const { order, orderId } = await importPies();

            const result = await ingestService.ingest(connection, {
                ...order,
                state: 'CANCELED',
                version: 2,
            });

            expect(result).toEqual({ outcome: 'cancelled', orderId });
            const after = await loadOrder(orderId);
            expect(after.status).toBe(ORDER_STATUSES.CANCELLED);
            expect(after.version).toBe(2);
        });

        it('retries once after a staff write between load and update, keeping the staff item', async () => {
            const { order, orderId } = await importPies();
            const spy = staffWritesBeforeNextUpdates(orderId, [scone]);

            const result = await ingestService.ingest(connection, {
                ...order,
                version: 2,
                lineItems: [line('l-pie', VAR_PIE, '5')],
            });

            expect(result).toEqual({ outcome: 'updated', orderId });
            expect(spy).toHaveBeenCalledTimes(2);
            const after = await loadOrder(orderId);
            expect(items(after)).toEqual(
                [
                    { menuItemId: applePie.id, quantity: 5 },
                    { menuItemId: scone.id, quantity: 1 },
                ].sort((a, b) => a.menuItemId - b.menuItemId),
            );
            // import 1, staff 2, ingest retry 3
            expect(after.version).toBe(3);
            const link = await linkFor(order.id!);
            expect(link?.squareVersion).toBe('2');
            const pieItem = after.orderedItems.find(
                (item) => item.menuItem.id === applePie.id,
            )!;
            expect(link?.lineMap).toEqual({ 'l-pie': [pieItem.id] });
        });

        it('retries a cancel after a staff write in between', async () => {
            const { order, orderId } = await importPies();
            staffWritesBeforeNextUpdates(orderId, [scone]);

            const result = await ingestService.ingest(connection, {
                ...order,
                state: 'CANCELED',
                version: 2,
            });

            expect(result).toEqual({ outcome: 'cancelled', orderId });
            const after = await loadOrder(orderId);
            expect(after.status).toBe(ORDER_STATUSES.CANCELLED);
            expect(items(after)).toHaveLength(2);
        });

        it('leaves the order to a later ingest when the retry conflicts too', async () => {
            const { order, orderId } = await importPies();
            staffWritesBeforeNextUpdates(orderId, [scone, cherryPie]);
            const v2 = {
                ...order,
                version: 2,
                lineItems: [line('l-pie', VAR_PIE, '5')],
            };

            await expect(ingestService.ingest(connection, v2)).resolves.toEqual(
                { outcome: 'conflict' },
            );

            // Only the two staff writes landed; Square's change didn't
            const after = await loadOrder(orderId);
            expect(after.version).toBe(3);
            expect(items(after)).toEqual(
                [
                    { menuItemId: applePie.id, quantity: 2 },
                    { menuItemId: cherryPie.id, quantity: 1 },
                    { menuItemId: scone.id, quantity: 1 },
                ].sort((a, b) => a.menuItemId - b.menuItemId),
            );
            // The link keeps version 1, so redelivery or re-sync applies v2
            expect((await linkFor(order.id!))?.squareVersion).toBe('1');

            jest.restoreAllMocks();
            expect(await ingestService.ingest(connection, v2)).toEqual({
                outcome: 'updated',
                orderId,
            });
            expect(
                items(await loadOrder(orderId)).find(
                    (i) => i.menuItemId === applePie.id,
                ),
            ).toEqual({ menuItemId: applePie.id, quantity: 5 });
        });
    });

    describe('cancellation and refunds', () => {
        const issueFor = (squareOrderId: string) =>
            issueRepo.findOne({
                where: { connectionId: connection.id, squareOrderId },
            });

        /** Imports a pie line and a pending unmapped line. */
        const importOrder = async (overrides: Partial<Square.Order> = {}) => {
            const order = squareOrder({
                version: 1,
                lineItems: [
                    line('l-pie', VAR_PIE, '2'),
                    line('l-new', VAR_UNMAPPED, '1'),
                ],
                ...overrides,
            });
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);
            return { order, orderId: result.orderId };
        };

        const expectCancelled = async (
            squareOrderId: string,
            orderId: number,
        ) => {
            const order = await loadOrder(orderId);
            expect(order.status).toBe(ORDER_STATUSES.CANCELLED);
            // Lines are untouched
            expect(items(order)).toEqual([
                { menuItemId: applePie.id, quantity: 2 },
            ]);
            expect(
                (await linesFor(squareOrderId)).map((l) => l.status),
            ).toEqual(['dismissed']);
            expect((await linkFor(squareOrderId))?.squareVersion).toBe('2');
        };

        it('cancels a CANCELED order and dismisses its pending lines', async () => {
            const { order, orderId } = await importOrder();
            const appendRevision = jest.spyOn(
                module.get(RevisionHistoryService),
                'appendRevision',
            );
            appendRevision.mockClear();

            const result = await ingestService.ingest(connection, {
                ...order,
                state: 'CANCELED',
                version: 2,
            });

            expect(result).toEqual({ outcome: 'cancelled', orderId });
            await expectCancelled(order.id!, orderId);
            expect(appendRevision.mock.calls[0][1]).toMatchObject({
                changeLog: { actor: { type: 'square_webhook' } },
            });

            // A repeated cancel is stale
            expect(
                await ingestService.ingest(connection, {
                    ...order,
                    state: 'CANCELED',
                    version: 2,
                }),
            ).toEqual({ outcome: 'stale' });
        });

        it('cancels when every pickup or delivery fulfillment is cancelled or failed', async () => {
            const { order, orderId } = await importOrder({
                fulfillments: [pickup(), pickup()],
            });

            const result = await ingestService.ingest(connection, {
                ...order,
                version: 2,
                fulfillments: [
                    { ...pickup(), state: 'CANCELED' },
                    { ...pickup(), state: 'FAILED' },
                ],
            });

            expect(result).toEqual({ outcome: 'cancelled', orderId });
            await expectCancelled(order.id!, orderId);
        });

        it('records a cancel of a detached order as an issue and leaves the order active', async () => {
            const { order, orderId } = await importOrder();
            await asStaff(() => detachService.detach(location.id, orderId));
            const updateSpy = jest.spyOn(orderService, 'update');

            const result = await ingestService.ingest(connection, {
                ...order,
                state: 'CANCELED',
                version: 2,
            });

            expect(result).toMatchObject({
                outcome: 'flagged',
                reason: 'cancelled_while_detached',
            });
            expect(updateSpy).not.toHaveBeenCalled();
            expect((await loadOrder(orderId)).status).toBe(
                ORDER_STATUSES.ACTIVE,
            );
            expect(await issueFor(order.id!)).toMatchObject({
                reason: 'cancelled_while_detached',
                status: 'open',
                orderId,
                locationId: location.id,
            });

            // Dismissed by staff: a redelivered cancel doesn't reopen it
            await issueRepo.update(
                { connectionId: connection.id, squareOrderId: order.id! },
                { status: 'dismissed' },
            );
            expect(
                await ingestService.ingest(connection, {
                    ...order,
                    state: 'CANCELED',
                    version: 3,
                }),
            ).toEqual({ outcome: 'skipped', reason: 'detached' });
            expect((await issueFor(order.id!))?.status).toBe('dismissed');
        });

        it('records returns as a refund_received issue and leaves the lines unchanged', async () => {
            const { order, orderId } = await importOrder();
            const before = await loadOrder(orderId);
            const returnOf = (uid: string): Square.OrderReturn => ({
                uid,
                returnLineItems: [
                    {
                        uid: `${uid}-line`,
                        sourceLineItemUid: 'l-pie',
                        quantity: '1',
                    },
                ],
            });
            const refunded = {
                ...order,
                version: 2,
                returns: [returnOf('ret-1')],
                returnAmounts: {
                    totalMoney: { amount: 1250n, currency: 'USD' as const },
                },
                tenders: [
                    {
                        type: 'CARD' as const,
                        cardDetails: { card: { last4: '4242' } },
                    },
                ],
            };

            expect(
                (await ingestService.ingest(connection, refunded)).outcome,
            ).toBe('updated');

            const after = await loadOrder(orderId);
            expect(after.status).toBe(ORDER_STATUSES.ACTIVE);
            expect(items(after)).toEqual(items(before));
            expect((await linesFor(order.id!)).map((l) => l.status)).toEqual([
                'pending',
            ]);
            const issue = await issueFor(order.id!);
            expect(issue).toMatchObject({
                reason: 'refund_received',
                status: 'open',
                orderId,
                locationId: location.id,
                squareVersion: '2',
                detail: {
                    refund: {
                        returnUids: ['ret-1'],
                        lines: [{ squareLineUid: 'l-pie', quantity: '1' }],
                        returnedAmount: { amount: '1250', currency: 'USD' },
                    },
                },
            });
            expect(JSON.stringify(issue?.detail)).not.toContain('4242');

            // Staff dismiss it; a later version with the same return keeps it
            // dismissed, a new return reopens it
            await issueRepo.update({ id: issue!.id }, { status: 'dismissed' });
            await ingestService.ingest(connection, { ...refunded, version: 3 });
            expect((await issueFor(order.id!))?.status).toBe('dismissed');

            await ingestService.ingest(connection, {
                ...refunded,
                version: 4,
                returns: [returnOf('ret-1'), returnOf('ret-2')],
            });
            expect(await issueFor(order.id!)).toMatchObject({
                status: 'open',
                detail: { refund: { returnUids: ['ret-1', 'ret-2'] } },
            });
        });

        it('changes no content on a fulfillment progress change alone', async () => {
            const { order, orderId } = await importOrder();
            const before = await loadOrder(orderId);
            const appendRevision = jest.spyOn(
                module.get(RevisionHistoryService),
                'appendRevision',
            );
            appendRevision.mockClear();

            const result = await ingestService.ingest(connection, {
                ...order,
                version: 2,
                fulfillments: [{ ...pickup(), state: 'PREPARED' }],
            });

            expect(result).toEqual({ outcome: 'updated', orderId });
            expect(appendRevision).not.toHaveBeenCalled();
            const after = await loadOrder(orderId);
            expect(after.status).toBe(ORDER_STATUSES.ACTIVE);
            // the update is an echo: it bumps the version but writes no revision
            expect(after.version).toBe(before.version + 1);
            expect(items(after)).toEqual(items(before));
            expect((await linesFor(order.id!)).map((l) => l.status)).toEqual([
                'pending',
            ]);
            expect(await issueFor(order.id!)).toBeNull();
        });

        it('resolves the open issue of a rejected order Square then cancels', async () => {
            const rejected = squareOrder({
                version: 1,
                fulfillments: [
                    {
                        type: 'PICKUP',
                        pickupDetails: { pickupAt: '2026-11-02T15:00:00Z' },
                    },
                ],
            });
            expect(
                (await ingestService.ingest(connection, rejected)).outcome,
            ).toBe('rejected');

            const result = await ingestService.ingest(connection, {
                ...rejected,
                state: 'CANCELED',
                version: 2,
            });

            expect(result).toEqual({ outcome: 'skipped', reason: 'cancelled' });
            expect((await issueFor(rejected.id!))?.status).toBe('resolved');
            expect(await linkFor(rejected.id!)).toBeNull();
        });
    });

    describe('pickup to delivery conversion', () => {
        const SQ_SPOT = `${P}-sq-spot`;
        const SPOT_ADDRESS = '1 Park Ave, Springfield, 01101';
        const OVERRIDE = 'Back door, 1 Park Ave';
        let spotLink: SquareLocationLink;

        /** Sets the spot link's rule (straight to the row, like a later edit). */
        const setRule = async (rule: Partial<SquareLocationLink>) => {
            await locationLinkRepo.update({ id: spotLink.id }, rule);
        };

        const customerPickup = (pickupAt = '2026-11-04T16:00:00Z') => ({
            ...pickup(pickupAt),
            pickupDetails: {
                ...pickup(pickupAt).pickupDetails,
                recipient: {
                    ...pickup(pickupAt).pickupDetails!.recipient,
                    address: { addressLine1: '99 Customer Rd' },
                },
            },
        });

        const customerDelivery = (): Square.Fulfillment => ({
            type: 'DELIVERY',
            deliveryDetails: {
                deliverAt: '2026-11-04T17:00:00Z',
                recipient: {
                    displayName: 'Jane Doe',
                    phoneNumber: '555-0100',
                    address: {
                        addressLine1: '12 Main St',
                        locality: 'Springfield',
                    },
                },
            },
        });

        const spotOrder = (overrides: Partial<Square.Order> = {}) =>
            squareOrder({
                locationId: SQ_SPOT,
                fulfillments: [customerPickup()],
                ...overrides,
            });

        const created = async (order: Square.Order) => {
            const result = await ingestService.ingest(connection, order);
            if (result.outcome !== 'created') throw new Error(result.outcome);
            return loadOrder(result.orderId);
        };

        beforeAll(async () => {
            // Cascades with the connection in the outer afterAll
            spotLink = await locationLinkRepo.save({
                connectionId: connection.id,
                squareLocationId: SQ_SPOT,
                squareName: `${P} Chill on Park`,
                timezone: 'America/New_York',
                squareAddress: SPOT_ADDRESS,
                enabled: true,
                locationId: location.id,
            });
        });

        afterEach(() => {
            module.get<FakeSquareClientFactory>(SquareClientFactory).reset();
        });

        beforeEach(async () => {
            await setRule({
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: null,
                squareAddress: SPOT_ADDRESS,
            });
        });

        it('imports a pickup as a delivery to the override, due at pickup time, for the customer, at the link location', async () => {
            await setRule({ deliveryAddressOverride: OVERRIDE });
            const order = spotOrder();

            const petsiOrder = await created(order);

            expect(petsiOrder).toMatchObject({
                locationId: location.id,
                fulfillmentType: 'delivery',
                deliveryAddress: OVERRIDE,
                recipient: 'Jane Doe',
                phoneNumber: '555-0100',
                email: 'jane@example.com',
            });
            expect(petsiOrder.fulfillmentDate.toISOString()).toBe(
                '2026-11-04T16:00:00.000Z',
            );
            expect(await linkFor(order.id!)).toMatchObject({
                locationLinkId: spotLink.id,
                convertedFromPickup: true,
                destinationAddress: OVERRIDE,
            });
        });

        it('delivers to the synced Square address without an override', async () => {
            const order = spotOrder();

            const petsiOrder = await created(order);

            expect(petsiOrder.deliveryAddress).toBe(SPOT_ADDRESS);
            expect(await linkFor(order.id!)).toMatchObject({
                convertedFromPickup: true,
                destinationAddress: SPOT_ADDRESS,
            });
        });

        it("keeps a delivery a delivery to the customer's address", async () => {
            const order = spotOrder({ fulfillments: [customerDelivery()] });

            const petsiOrder = await created(order);

            expect(petsiOrder).toMatchObject({
                fulfillmentType: 'delivery',
                deliveryAddress: '12 Main St, Springfield',
            });
            expect(await linkFor(order.id!)).toMatchObject({
                convertedFromPickup: false,
                destinationAddress: null,
            });
        });

        it('keeps a pickup at an as_is link a pickup', async () => {
            await setRule({ pickupHandling: 'as_is' });
            const order = spotOrder();

            const petsiOrder = await created(order);

            // Unchanged import: the pickup recipient's own address
            expect(petsiOrder).toMatchObject({
                fulfillmentType: 'pickup',
                deliveryAddress: '99 Customer Rd',
            });
            expect((await linkFor(order.id!))?.convertedFromPickup).toBe(false);
        });

        it('keeps the imported type and address when the rule or override changes', async () => {
            const converted = spotOrder({ version: 1 });
            const asIs = spotOrder({ version: 1 });
            const first = await created(converted);
            await setRule({ pickupHandling: 'as_is' });
            const second = await created(asIs);

            // Now the rule flips both ways and the override changes
            await setRule({
                pickupHandling: 'as_is',
                deliveryAddressOverride: OVERRIDE,
            });
            const convertedResult = await ingestService.ingest(connection, {
                ...converted,
                version: 2,
                fulfillments: [customerPickup('2026-11-05T16:00:00Z')],
            });
            await setRule({ pickupHandling: 'deliver_to_spot' });
            const asIsResult = await ingestService.ingest(connection, {
                ...asIs,
                version: 2,
                fulfillments: [customerPickup('2026-11-05T16:00:00Z')],
            });

            expect(convertedResult.outcome).toBe('updated');
            expect(asIsResult.outcome).toBe('updated');
            const firstAfter = await loadOrder(first.id);
            expect(firstAfter).toMatchObject({
                fulfillmentType: 'delivery',
                deliveryAddress: SPOT_ADDRESS,
            });
            // Time and contact still sync
            expect(firstAfter.fulfillmentDate.toISOString()).toBe(
                '2026-11-05T16:00:00.000Z',
            );
            expect(await loadOrder(second.id)).toMatchObject({
                fulfillmentType: 'pickup',
                deliveryAddress: '99 Customer Rd',
            });
            expect(await linkFor(converted.id!)).toMatchObject({
                convertedFromPickup: true,
                destinationAddress: SPOT_ADDRESS,
            });
            expect(await linkFor(asIs.id!)).toMatchObject({
                convertedFromPickup: false,
                destinationAddress: null,
            });
        });

        it('recomputes when Square switches between PICKUP and DELIVERY', async () => {
            const order = spotOrder({ version: 1 });
            const petsiOrder = await created(order);

            await ingestService.ingest(connection, {
                ...order,
                version: 2,
                fulfillments: [customerDelivery()],
            });
            expect(await loadOrder(petsiOrder.id)).toMatchObject({
                fulfillmentType: 'delivery',
                deliveryAddress: '12 Main St, Springfield',
            });
            expect(await linkFor(order.id!)).toMatchObject({
                convertedFromPickup: false,
                destinationAddress: null,
            });

            // Back to a pickup: the link's current rule and override apply
            await setRule({ deliveryAddressOverride: OVERRIDE });
            await ingestService.ingest(connection, {
                ...order,
                version: 3,
                fulfillments: [customerPickup()],
            });
            expect(await loadOrder(petsiOrder.id)).toMatchObject({
                fulfillmentType: 'delivery',
                deliveryAddress: OVERRIDE,
            });
            expect(await linkFor(order.id!)).toMatchObject({
                convertedFromPickup: true,
                destinationAddress: OVERRIDE,
            });
        });

        it('shows a converted order as from the Square location, frozen against later rule changes', async () => {
            const petsiOrder = await created(spotOrder());
            const source = () =>
                asStaff(() =>
                    orderController.findOneOrderResponse(petsiOrder.id),
                ).then((response) => response.squareSource);

            expect(await source()).toEqual({
                squareLocationName: `${P} Chill on Park`,
                convertedFromPickup: true,
            });

            await setRule({ pickupHandling: 'as_is' });
            expect(await source()).toEqual({
                squareLocationName: `${P} Chill on Park`,
                convertedFromPickup: true,
            });
        });

        it("rejects staff edits to a converted order's type and address", async () => {
            const petsiOrder = await created(spotOrder());

            const err: unknown = await asStaff(() =>
                orderService.update(
                    petsiOrder.id,
                    withAddedItems(petsiOrder, {
                        fulfillmentType: 'pickup',
                        deliveryAddress: 'Elsewhere',
                    }),
                ),
            ).catch((e: unknown) => e);

            expect(err).toBeInstanceOf(ValidationException);
            expectValidationErrorPayload(
                (err as ValidationException).errors,
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'fulfillmentType',
                    'deliveryAddress',
                ]),
            );
            // Echoing the stored converted values is fine
            await asStaff(() =>
                orderService.update(
                    petsiOrder.id,
                    withAddedItems(petsiOrder, {}),
                ),
            );
        });

        it('records delivery_address_missing with no order, and a retry after an address is set imports it', async () => {
            await setRule({ squareAddress: null });
            const order = spotOrder();

            const result = await ingestService.ingest(connection, order);

            expect(result).toMatchObject({
                outcome: 'rejected',
                reason: 'delivery_address_missing',
            });
            expect(await linkFor(order.id!)).toBeNull();
            expect(
                await orderRepo.count({
                    where: { locationId: location.id },
                }),
            ).toBe(0);
            const issue = await issueRepo.findOneOrFail({
                where: { connectionId: connection.id, squareOrderId: order.id },
            });
            expect(issue).toMatchObject({
                reason: 'delivery_address_missing',
                status: 'open',
                locationId: location.id,
                orderId: null,
                squareLocationId: SQ_SPOT,
            });

            await setRule({ deliveryAddressOverride: OVERRIDE });
            module.get<FakeSquareClientFactory>(
                SquareClientFactory,
            ).sellerApi.orders.get = () => Promise.resolve({ order });
            const retried = await asStaff(() =>
                module
                    .get(SquareOrderIssueService)
                    .retry({ locationId: location.id }, issue.id),
            );

            expect(retried.status).toBe('resolved');
            const link = await linkFor(order.id!);
            expect(link).toMatchObject({
                convertedFromPickup: true,
                destinationAddress: OVERRIDE,
            });
            expect(await loadOrder(link!.orderId!)).toMatchObject({
                fulfillmentType: 'delivery',
                deliveryAddress: OVERRIDE,
            });
        });
    });

    describe('revision actor', () => {
        let appendRevision: jest.SpiedFunction<
            RevisionHistoryService['appendRevision']
        >;

        beforeEach(() => {
            appendRevision = jest.spyOn(
                module.get(RevisionHistoryService),
                'appendRevision',
            );
            appendRevision.mockClear();
        });

        it.each([
            [
                'square_webhook without a triggering user',
                {},
                { type: 'square_webhook' },
            ],
            [
                'the triggering user',
                { actorUserId: 42 },
                { type: 'user', id: 42 },
            ],
        ])('records %s', async (_label, opts, actor) => {
            await ingestService.ingest(connection, squareOrder({}), opts);

            expect(appendRevision.mock.calls[0][1]).toMatchObject({
                changeLog: {
                    kind: 'created',
                    actor,
                },
            });
        });
    });
});
