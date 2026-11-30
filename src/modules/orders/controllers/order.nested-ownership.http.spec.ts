import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
    ValidationErrorResponse,
} from '../../../common/validation/validation-error';
import {
    createHttpTestApp,
    RecordingLogger,
} from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order } from '../entities/order.entity';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderTestingUtil } from '../utils/order-testing.util';

const P = `t${Date.now()}`;

type Fixture = {
    locationId: number;
    category: OrderCategory;
    size: MenuItemSize;
    /** A second size on `menuItem`, so two line items don't collide as DUPLICATE_ITEMS. */
    altSize: MenuItemSize;
    menuItem: MenuItem;
};

/**
 * Order item rows over HTTP. A row `id` must name a current item of the order
 * being updated: a missing or foreign one is `INVALID_REFERENCE` at the row's
 * index (the logged path carries the db id), and an `id` on create is
 * `INCONSISTENT_STATE`. Neither may reparent the row. The order item and
 * contained item routes are read-only and uncached.
 */
describe('order item rows (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;
    let currentUser: TestUser;

    let orderRepo: Repository<Order>;
    let orderItemRepo: Repository<OrderMenuItem>;
    let categoryRepo: Repository<OrderCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let menuItemRepo: Repository<MenuItem>;
    let locationRepo: Repository<Location>;
    let otherBusiness: Business;

    let home: Fixture;
    let other: Fixture;
    const orderIds: number[] = [];

    const userFor = (f: Fixture): TestUser => ({
        isOwner: false,
        locations: [{ locationId: f.locationId, roles: ['staff'] }],
    });

    async function seedFixture(
        locationId: number,
        businessId: number,
        tag: string,
    ) {
        const category = await categoryRepo.save({
            businessId,
            name: `${P}-${tag}-order-cat`,
        });
        const size = await sizeRepo.save({
            businessId,
            name: `${P}-${tag}-size`,
        });
        const altSize = await sizeRepo.save({
            businessId,
            name: `${P}-${tag}-alt-size`,
        });
        const menuItem = await menuItemRepo.save({
            businessId,
            name: `${P}-${tag}-single`,
            type: MENU_ITEM_TYPES.SINGLE,
            sizes: [size, altSize],
        });
        return { locationId, category, size, altSize, menuItem };
    }

    /** A full order body; `version` is added on PUT. */
    const orderBody = (f: Fixture, recipient: string, items: object[]) => ({
        recipient,
        fulfillmentDate: new Date().toISOString(),
        fulfillmentType: 'pickup',
        fulfillmentContactName: null,
        deliveryAddress: null,
        phoneNumber: null,
        email: null,
        note: null,
        isFrozen: false,
        status: 'ACTIVE',
        categoryId: f.category.id,
        locationId: f.locationId,
        orderedItems: items,
        recurrenceSchedule: null,
    });

    /** A full row updating item `id`, on `f`'s menu item. */
    const updateItem = (
        f: Fixture,
        id: number,
        quantity = 1,
        size = f.size,
    ) => ({
        id,
        menuItemId: f.menuItem.id,
        sizeId: size.id,
        quantity,
        containerOrderMenuItems: [],
    });

    async function postOrder(
        f: Fixture,
        recipient: string,
        size = f.size,
    ): Promise<Order> {
        currentUser = userFor(f);
        const res = await request(app.getHttpServer())
            .post('/orders')
            .send(
                orderBody(f, recipient, [
                    {
                        menuItemId: f.menuItem.id,
                        sizeId: size.id,
                        quantity: 1,
                        containerOrderMenuItems: [],
                    },
                ]),
            );
        expect(res.status).toBe(201);
        const order = res.body as Order;
        orderIds.push(order.id);
        return order;
    }

    async function itemsOf(orderId: number): Promise<OrderMenuItem[]> {
        return orderItemRepo.find({
            where: { parentOrder: { id: orderId } },
        });
    }

    /** PUTs the full order with `items`, at its current version. */
    async function putOrderedItems(order: Order, items: object[]) {
        const { version } = await orderRepo.findOneOrFail({
            where: { id: order.id },
        });
        currentUser = userFor(home);
        return request(app.getHttpServer())
            .put(`/orders/${order.id}`)
            .send({ ...orderBody(home, order.recipient, items), version });
    }

    function validationErrors(res: request.Response): ValidationErrorResponse {
        return (
            res.body as {
                details: { validationErrors: ValidationErrorResponse };
            }
        ).details.validationErrors;
    }

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule();
        const testingUtil = module.get(OrderTestingUtil);

        orderRepo = module.get(getRepositoryToken(Order));
        orderItemRepo = module.get(getRepositoryToken(OrderMenuItem));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        locationRepo = module.get(getRepositoryToken(Location));

        // An order's category and items must be in its location's business,
        // so the home fixture uses the default location's business.
        home = await seedFixture(
            await testingUtil.getDefaultLocationId(),
            await testingUtil.getDefaultBusinessId(),
            'home',
        );

        otherBusiness = await seedBusiness(
            locationRepo.manager.getRepository(Business),
            P,
            'other-business',
        );
        const otherLocation = await locationRepo.save({
            businessId: otherBusiness.id,
            name: `${P}-other-location`,
        });
        other = await seedFixture(otherLocation.id, otherBusiness.id, 'other');

        currentUser = userFor(home);
        ({ app, logger } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        if (orderIds.length) await orderRepo.delete(orderIds);
        for (const f of [home, other]) {
            await menuItemRepo.delete(f.menuItem.id);
            await sizeRepo.delete([f.size.id, f.altSize.id]);
            await categoryRepo.delete(f.category.id);
        }
        await locationRepo.delete(other.locationId);
        await locationRepo.manager
            .getRepository(Business)
            .delete(otherBusiness.id);
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('returns INVALID_REFERENCE (not 500) at the row index for an id that does not exist, logged once at warn with the db id', async () => {
        const orderA = await postOrder(home, `${P}-a-missing`);

        const res = await putOrderedItems(orderA, [
            updateItem(home, 9_999_999, 2),
        ]);

        expect(res.status).toBe(400);
        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                code: 'VALIDATION_ERROR',
            }),
        );
        const errors = validationErrors(res);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );

        expect(logger.logs.filter((l) => l.level === 'error')).toHaveLength(0);
        const warns = logger.logs.filter((l) => l.level === 'warn');
        expect(warns).toHaveLength(1);
        expect(warns[0].payload).toEqual(
            expect.objectContaining({
                source: 'business',
                errors: expect.arrayContaining([
                    expect.objectContaining({
                        path: 'orderedItems[0](id=9999999)',
                        code: 'INVALID_REFERENCE',
                        value: 9_999_999,
                    }),
                ]) as unknown,
            }),
        );

        // order A is untouched
        const itemsA = await itemsOf(orderA.id);
        expect(itemsA).toHaveLength(1);
        expect(itemsA[0].quantity).toBe(1);
    });

    it("returns INVALID_REFERENCE for another order's item id and leaves that item on its order", async () => {
        const orderA = await postOrder(home, `${P}-a-cross`);
        const orderB = await postOrder(home, `${P}-b-cross`, home.altSize);
        const [itemB] = await itemsOf(orderB.id);
        const [itemA] = await itemsOf(orderA.id);

        const res = await putOrderedItems(orderA, [
            updateItem(home, itemA.id),
            updateItem(home, itemB.id, 7, home.altSize),
        ]);

        expect(res.status).toBe(400);
        const errors = validationErrors(res);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 1 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
        // the response identifies rows by index only, never by db id
        expect(JSON.stringify(res.body)).not.toContain(String(itemB.id));

        const reloaded = await orderItemRepo.findOneOrFail({
            where: { id: itemB.id },
            relations: ['parentOrder'],
        });
        expect(reloaded.parentOrder.id).toBe(orderB.id);
        expect(reloaded.quantity).toBe(1);
        expect(await itemsOf(orderA.id)).toHaveLength(1);
    });

    it("rejects another location's item id as an item of another order, and leaves it unchanged", async () => {
        const orderA = await postOrder(home, `${P}-a-location`);
        const orderB = await postOrder(other, `${P}-b-location`);
        const [itemB] = await itemsOf(orderB.id);

        const res = await putOrderedItems(orderA, [
            updateItem(home, itemB.id, 7),
        ]);

        expect(res.status).toBe(400);
        const errors = validationErrors(res);
        expectValidationErrorSize(errors, 1);
        // The id check doesn't look at location: it's a row under another parent.
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );

        const reloaded = await orderItemRepo.findOneOrFail({
            where: { id: itemB.id },
            relations: ['parentOrder'],
        });
        expect(reloaded.parentOrder.id).toBe(orderB.id);
        expect(reloaded.locationId).toBe(other.locationId);
        expect(reloaded.quantity).toBe(1);
    });

    it('rejects a row id on create as INCONSISTENT_STATE and leaves the item on its order', async () => {
        const orderB = await postOrder(home, `${P}-b-create`);
        const [itemB] = await itemsOf(orderB.id);

        currentUser = userFor(home);
        const res = await request(app.getHttpServer())
            .post('/orders')
            .send(
                orderBody(home, `${P}-create-with-id`, [
                    updateItem(home, itemB.id, 3),
                ]),
            );

        expect(res.status).toBe(400);
        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                code: 'VALIDATION_ERROR',
            }),
        );
        expectValidationErrorPayload(
            validationErrors(res),
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'id',
            ]),
        );
        const reloaded = await orderItemRepo.findOneOrFail({
            where: { id: itemB.id },
            relations: ['parentOrder'],
        });
        expect(reloaded.parentOrder.id).toBe(orderB.id);
    });

    it('rejects an item row without its containerOrderMenuItems array as INVALID_REQUEST', async () => {
        const order = await postOrder(home, `${P}-no-contents`);
        const [item] = await itemsOf(order.id);
        const { containerOrderMenuItems: _omit, ...row } = updateItem(
            home,
            item.id,
            3,
        );

        const res = await putOrderedItems(order, [row]);

        expect(res.status).toBe(400);
        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                code: 'INVALID_REQUEST',
            }),
        );
        expect(
            (res.body as { details: { fields: string[] } }).details.fields,
        ).toContain('orderedItems.0.containerOrderMenuItems');
        expect((await itemsOf(order.id))[0].quantity).toBe(1);
    });

    describe('child routes', () => {
        it.each([
            ['post', '/order-menu-items'],
            ['put', '/order-menu-items/:id'],
            ['delete', '/order-menu-items/:id'],
            ['post', '/order-container-items'],
            ['put', '/order-container-items/:id'],
            ['delete', '/order-container-items/:id'],
        ] as const)('%s %s is 404', async (method, path) => {
            const order = await postOrder(home, `${P}-route-${method}`);
            const [item] = await itemsOf(order.id);

            currentUser = userFor(home);
            const res = await request(app.getHttpServer())
                [method](path.replace(':id', String(item.id)))
                .send({
                    ...updateItem(home, item.id, 5),
                    parentOrderId: order.id,
                });
            expect(res.status).toBe(404);
            expect(
                await orderItemRepo.findOne({ where: { id: item.id } }),
            ).toEqual(expect.objectContaining({ quantity: 1 }));
        });

        it('order item reads reflect a parent write straight away (not cached)', async () => {
            const order = await postOrder(home, `${P}-uncached`);
            const [item] = await itemsOf(order.id);
            const server = app.getHttpServer() as App;
            currentUser = userFor(home);

            const before = await request(server).get(
                `/order-menu-items/${item.id}`,
            );
            expect((before.body as OrderMenuItem).quantity).toBe(1);
            const list = await request(server)
                .get('/order-menu-items')
                .query({
                    filters: [`parentOrder=${order.id}`],
                });
            expect(
                (list.body as { items: OrderMenuItem[] }).items,
            ).toHaveLength(1);

            const put = await putOrderedItems(order, [
                updateItem(home, item.id, 4),
            ]);
            expect(put.status).toBe(200);
            currentUser = userFor(home);

            const after = await request(server).get(
                `/order-menu-items/${item.id}`,
            );
            expect((after.body as OrderMenuItem).quantity).toBe(4);

            await putOrderedItems(order, []);
            currentUser = userFor(home);
            const gone = await request(server).get(
                `/order-menu-items/${item.id}`,
            );
            expect(gone.status).toBe(404);
            const emptied = await request(server)
                .get('/order-menu-items')
                .query({
                    filters: [`parentOrder=${order.id}`],
                });
            expect(
                (emptied.body as { items: OrderMenuItem[] }).items,
            ).toHaveLength(0);
        });
    });
});
