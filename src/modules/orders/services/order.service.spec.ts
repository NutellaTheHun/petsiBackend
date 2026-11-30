import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { OrderMenuItemRowDto } from '../dto/order-menu-item/order-menu-item-row.dto';
import { OrderDto } from '../dto/order/order.dto';
import { RecurringOrderScheduleDto } from '../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { OrderContainerItem } from '../entities/order-container-item.entity';
import { Order } from '../entities/order.entity';
import { RecurringOrderSchedule } from '../entities/recurring-order-schedule.entity';
import {
    orderContainerItemToRowDto,
    orderMenuItemToRowDto,
} from '../utils/entity-transformers/order-menu-item.dto.transformer';
import { orderToDto } from '../utils/entity-transformers/order.dto.transformer';
import { recurringOrderScheduleToDto } from '../utils/entity-transformers/recurring-order-schedule.dto.transformer';
import { OCCURRENCE_STATES, OCCURRENCE_TYPES } from '../utils/occurence-types';
import { ORDER_STATUSES } from '../utils/order-statuses';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { newOrderDto, OrderTestingUtil } from '../utils/order-testing.util';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { OrderWriteHooks } from './order-write-hooks.service';
import { OrderService } from './order.service';

class TestableOrderService extends OrderService {
    async createEntityForTest(
        dto: OrderDto,
        manager: EntityManager,
    ): Promise<Order> {
        const entity = await this.createEntity(dto, manager);
        await this.afterCreateInTransaction(manager, entity);
        return entity;
    }
    async updateEntityForTest(
        dto: OrderDto,
        entity: Order,
        manager: EntityManager,
    ): Promise<void> {
        return this.updateEntity(dto, manager, entity);
    }
}

const P = `t${Date.now()}`;

describe('order service', () => {
    let orderService: TestableOrderService;
    let testingUtil: OrderTestingUtil;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let orderRepo: Repository<Order>;
    let categoryRepo: Repository<OrderCategory>;
    let orderMenuItemRepo: Repository<OrderMenuItem>;
    let orderContainerItemRepo: Repository<OrderContainerItem>;
    let writeHooks: OrderWriteHooks;
    let menuItemRepo: Repository<MenuItem>;
    let menuItemContainerItemRepo: Repository<MenuItemContainerItem>;
    let menuItemCategoryRepo: Repository<MenuItemCategory>;
    let menuItemSizeRepo: Repository<MenuItemSize>;
    let recurringOrderScheduleRepo: Repository<RecurringOrderSchedule>;

    let categories: OrderCategory[];
    let orders: Order[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let containerLines: MenuItemContainerItem[];
    let orderMenuItems: OrderMenuItem[];
    let recurringOrder: Order;
    let menuItemCategories: MenuItemCategory[];
    let menuItemSizes: MenuItemSize[];
    let requestContext: TestRequestContextService;
    let fixtureLocationId: number;

    const setAdminContext = () =>
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule({
            orderServiceClass: TestableOrderService,
        });

        testingUtil = module.get<OrderTestingUtil>(OrderTestingUtil);
        dataSource = module.get(DataSource);
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        orderService = module.get<TestableOrderService>(OrderService);
        orderRepo = module.get(getRepositoryToken(Order));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        orderMenuItemRepo = module.get(getRepositoryToken(OrderMenuItem));
        orderContainerItemRepo = module.get(
            getRepositoryToken(OrderContainerItem),
        );
        writeHooks = module.get(OrderWriteHooks);
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        menuItemContainerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        menuItemCategoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        menuItemSizeRepo = module.get(getRepositoryToken(MenuItemSize));
        recurringOrderScheduleRepo = module.get(
            getRepositoryToken(RecurringOrderSchedule),
        );
        fixtureLocationId = await testingUtil.getDefaultLocationId();
        setAdminContext();

        ({
            categories,
            orders,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            containerLines,
            orderMenuItems,
            recurringOrder,
            menuItemCategories,
            menuItemSizes,
        } = await testingUtil.seedRecurringOrder(P));
    });

    afterAll(async () => {
        await orderMenuItemRepo.delete(orderMenuItems.map((i) => i.id));
        await orderRepo.delete([...orders, recurringOrder].map((o) => o.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await menuItemContainerItemRepo.delete(containerLines.map((l) => l.id));
        await menuItemRepo.delete(
            [...singleItems, ...fixedContainerItems, ...varContainerItems].map(
                (i) => i.id,
            ),
        );
        await menuItemSizeRepo.delete(menuItemSizes.map((s) => s.id));
        await menuItemCategoryRepo.delete(menuItemCategories.map((c) => c.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        setAdminContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** A new item row (no id) for a single, at its first size. */
    const singleRow = (item: MenuItem, quantity = 1) =>
        plainToInstance(OrderMenuItemRowDto, {
            menuItemId: item.id,
            sizeId: item.sizes[0].id,
            quantity,
            containerOrderMenuItems: [],
        });

    /** The menu container lines of a container at one of its sizes. */
    const linesFor = (container: MenuItem, sizeId: number) =>
        containerLines.filter(
            (l) =>
                l.parentMenuItem.id === container.id &&
                l.parentItemSize.id === sizeId,
        );

    const itemsOf = (orderId: number) =>
        orderMenuItemRepo.find({
            where: { parentOrder: { id: orderId } },
            relations: ['menuItem', 'size'],
            order: { id: 'ASC' },
        });

    const containedOf = (itemId: number) =>
        orderContainerItemRepo.find({
            where: { parentOrderMenuItem: { id: itemId } },
            order: { id: 'ASC' },
        });

    const loadForUpdate = (id: number) =>
        orderRepo.findOneOrFail({
            where: { id },
            relations: [
                'category',
                'orderedItems',
                'orderedItems.menuItem',
                'orderedItems.size',
                'orderedItems.containerOrderMenuItems',
                'orderedItems.containerOrderMenuItems.containedMenuItem',
                'orderedItems.containerOrderMenuItems.containedItemSize',
                'recurrenceSchedule',
            ],
        });

    it('should create order with item rows', async () => {
        const menuItem = singleItems[0];
        const dto = newOrderDto({
            recipient: `${P}-created-recipient`,
            fulfillmentDate: new Date('2026-02-01'),
            fulfillmentType: 'pickup',
            categoryId: categories[0].id,
            locationId: fixtureLocationId,
            orderedItems: [singleRow(menuItem, 2)],
        });

        await dataSource.transaction(async (manager) => {
            const result = await orderService.createEntityForTest(dto, manager);
            testCtx.addCleanupFunction(async () => {
                await orderRepo.delete(result.id);
            });
            expect(result.id).toBeDefined();
            expect(result.recipient).toEqual(dto.recipient);
            expect(result.orderedItems.map((i) => i.quantity)).toEqual([2]);
        });
    });

    it('should update order', async () => {
        const newRecipient = `${P}-updated-recipient`;
        const toUpdate = await loadForUpdate(orders[0].id);

        const dto = orderToDto(toUpdate, { recipient: newRecipient });

        await dataSource.transaction(async (manager) => {
            await orderService.updateEntityForTest(dto, toUpdate, manager);
        });

        const result = await orderRepo.findOneOrFail({
            where: { id: toUpdate.id },
        });
        expect(result.recipient).toEqual(newRecipient);
    });

    describe('ordered items lifecycle (items and contained items are full sets)', () => {
        const container = () => fixedContainerItems[0];
        const containerSizeId = () => container().sizes[0].id;
        let order: Order;
        /** Item ids as created, in the create request's order. */
        let singleId: number;
        let containerItemId: number;
        let containedIds: number[];

        it('creates the order with items and contained items, returned in incoming order', async () => {
            const [lineA, lineB] = linesFor(container(), containerSizeId());
            order = await orderService.create(
                newOrderDto({
                    recipient: `${P}-items-lifecycle`,
                    fulfillmentDate: new Date('2026-02-01'),
                    fulfillmentType: 'pickup',
                    categoryId: categories[0].id,
                    locationId: fixtureLocationId,
                    orderedItems: [
                        plainToInstance(OrderMenuItemRowDto, {
                            menuItemId: container().id,
                            sizeId: containerSizeId(),
                            quantity: 1,
                            containerOrderMenuItems: [lineB, lineA].map(
                                (l, i) => ({
                                    containedMenuItemId: l.containedMenuItem.id,
                                    containedItemSizeId: l.containedItemSize.id,
                                    quantity: i + 2,
                                }),
                            ),
                        }),
                        singleRow(singleItems[2], 3),
                    ],
                }),
            );
            expect(order.orderedItems.map((i) => i.menuItem.id)).toEqual([
                container().id,
                singleItems[2].id,
            ]);
            [containerItemId, singleId] = order.orderedItems.map((i) => i.id);
            const contained = order.orderedItems[0].containerOrderMenuItems;
            expect(contained?.map((c) => c.quantity)).toEqual([2, 3]);
            containedIds = (contained ?? []).map((c) => c.id);
            expect(
                (await containedOf(containerItemId)).map((c) => c.id).sort(),
            ).toEqual([...containedIds].sort());
            expect(
                (await itemsOf(order.id)).every(
                    (i) => i.locationId === fixtureLocationId,
                ),
            ).toBe(true);
        });

        it('updates, creates and deletes items and contained items in one save', async () => {
            const [keptContained, droppedContained] = containedIds;
            const current = await loadForUpdate(order.id);
            const containerItem = current.orderedItems.find(
                (i) => i.id === containerItemId,
            )!;
            const dropped = containerItem.containerOrderMenuItems!.find(
                (c) => c.id === droppedContained,
            )!;

            await orderService.update(
                order.id,
                orderToDto(current, {
                    orderedItems: [
                        // new item first: the array order is the response order
                        singleRow(singleItems[3], 4),
                        {
                            id: containerItemId,
                            menuItemId: container().id,
                            sizeId: containerSizeId(),
                            quantity: 2,
                            containerOrderMenuItems: [
                                {
                                    ...orderContainerItemToRowDto(
                                        containerItem.containerOrderMenuItems!.find(
                                            (c) => c.id === keptContained,
                                        )!,
                                    ),
                                    quantity: 7,
                                },
                                // a new row for the dropped one's item and size
                                {
                                    containedMenuItemId:
                                        dropped.containedMenuItem.id,
                                    containedItemSizeId:
                                        dropped.containedItemSize.id,
                                    quantity: 1,
                                },
                            ],
                        },
                    ],
                }),
            );

            const items = await itemsOf(order.id);
            expect(items.map((i) => i.id)).not.toContain(singleId);
            expect(items).toHaveLength(2);
            expect(items.find((i) => i.id === containerItemId)?.quantity).toBe(
                2,
            );
            const added = items.find((i) => i.id !== containerItemId);
            expect(added?.menuItem.id).toBe(singleItems[3].id);
            expect(added?.locationId).toBe(fixtureLocationId);

            const contained = await containedOf(containerItemId);
            expect(contained).toHaveLength(2);
            expect(
                contained.find((c) => c.id === keptContained)?.quantity,
            ).toBe(7);
            expect(contained.map((c) => c.id)).not.toContain(droppedContained);
            const newContained = contained.find((c) => c.id !== keptContained);
            expect(newContained?.containedMenuItem.id).toBe(
                dropped.containedMenuItem.id,
            );
            expect(newContained?.locationId).toBe(fixtureLocationId);
        });

        it('an echo keeps the items and contained items and bumps the version', async () => {
            const itemsBefore = await itemsOf(order.id);
            const containedBefore = await containedOf(containerItemId);
            const current = await loadForUpdate(order.id);

            const result = await orderService.update(
                order.id,
                orderToDto(current),
            );

            expect(result.version).toBe(current.version + 1);
            expect(await itemsOf(order.id)).toEqual(itemsBefore);
            expect(await containedOf(containerItemId)).toEqual(containedBefore);
        });

        it('a contained-items-only change bumps the version', async () => {
            const current = await loadForUpdate(order.id);
            const containerItem = current.orderedItems.find(
                (i) => i.id === containerItemId,
            )!;

            const result = await orderService.update(
                order.id,
                orderToDto(current, {
                    orderedItems: current.orderedItems.map((i) =>
                        i.id === containerItemId
                            ? orderMenuItemToRowDto(i, {
                                  containerOrderMenuItems:
                                      containerItem.containerOrderMenuItems!.map(
                                          (c) =>
                                              orderContainerItemToRowDto(c, {
                                                  quantity: c.quantity + 1,
                                              }),
                                      ),
                              })
                            : orderMenuItemToRowDto(i),
                    ),
                }),
            );

            expect(result.version).toBe(current.version + 1);
            expect(
                (await containedOf(containerItemId)).map((c) => c.quantity),
            ).toEqual(
                containerItem
                    .containerOrderMenuItems!.sort((x, y) => x.id - y.id)
                    .map((c) => c.quantity + 1),
            );
        });

        it('deletes every item, with its contained items, for []', async () => {
            await orderService.update(
                order.id,
                orderToDto(await loadForUpdate(order.id), { orderedItems: [] }),
            );
            expect(await itemsOf(order.id)).toHaveLength(0);
            expect(await containedOf(containerItemId)).toHaveLength(0);
        });

        it('should remove the order', async () => {
            await orderService.remove(order.id);
            await expect(orderService.findOne(order.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    describe('versioning', () => {
        let order: Order;

        afterAll(async () => {
            if (order) await orderRepo.delete(order.id);
        });

        it('create returns version 1', async () => {
            order = await orderService.create(
                newOrderDto({
                    recipient: `${P}-versioned`,
                    fulfillmentDate: new Date('2026-02-01'),
                    fulfillmentType: 'pickup',
                    categoryId: categories[0].id,
                    locationId: fixtureLocationId,
                    orderedItems: [singleRow(singleItems[0])],
                }),
            );
            expect(order.version).toBe(1);
        });

        it('an update with the current version returns the next one', async () => {
            const result = await orderService.update(
                order.id,
                orderToDto(await loadForUpdate(order.id), {
                    note: `${P}-v2`,
                }),
            );
            expect(result.version).toBe(2);
            expect(
                (await orderRepo.findOneOrFail({ where: { id: order.id } }))
                    .version,
            ).toBe(2);
        });

        it('a stale version throws VERSION_CONFLICT and changes nothing', async () => {
            const current = await loadForUpdate(order.id);
            await expect(
                orderService.update(
                    order.id,
                    orderToDto(current, {
                        note: `${P}-stale`,
                        orderedItems: [],
                        version: current.version - 1,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);

            const after = await loadForUpdate(order.id);
            expect(after.version).toBe(current.version);
            expect(after.note).toBe(`${P}-v2`);
            expect(after.orderedItems).toHaveLength(1);
        });

        it('an items-only change bumps the version', async () => {
            const current = await loadForUpdate(order.id);
            const result = await orderService.update(
                order.id,
                orderToDto(current, {
                    orderedItems: [
                        orderMenuItemToRowDto(current.orderedItems[0], {
                            quantity: current.orderedItems[0].quantity + 1,
                        }),
                    ],
                }),
            );
            expect(result.version).toBe(current.version + 1);
        });

        it('rejects an update without a version', async () => {
            const current = await loadForUpdate(order.id);
            await expect(
                orderService.update(
                    order.id,
                    orderToDto(current, { version: undefined }),
                ),
            ).rejects.toThrow();
            expect((await loadForUpdate(order.id)).version).toBe(
                current.version,
            );
        });
    });

    describe('generated occurrences', () => {
        let template: Order;
        let occurrenceId: number;

        beforeAll(async () => {
            const fulfillmentDate = new Date();
            fulfillmentDate.setHours(12, 0, 0, 0);
            template = await orderService.createEntityForTest(
                newOrderDto({
                    recipient: `${P}-promote-gen-test`,
                    fulfillmentDate,
                    fulfillmentType: 'pickup',
                    categoryId: categories[0].id,
                    locationId: fixtureLocationId,
                    orderedItems: [singleRow(singleItems[0])],
                    recurrenceSchedule: plainToInstance(
                        RecurringOrderScheduleDto,
                        {
                            frequency: 'WEEKLY',
                            interval: 1,
                            daysOfWeek: [fulfillmentDate.getDay()],
                            startDate: fulfillmentDate,
                        },
                    ),
                }),
                dataSource.manager,
            );
            occurrenceId = (
                await orderRepo.findOneOrFail({
                    where: {
                        templateOrderId: template.id,
                        occurrenceType: OCCURRENCE_TYPES.OCCURRENCE,
                        occurrenceState: OCCURRENCE_STATES.GENERATED,
                    },
                })
            ).id;
        });

        afterAll(async () => {
            await orderRepo.delete({ templateOrderId: template.id });
            await orderRepo.delete(template.id);
        });

        it('an echoed update leaves a generated occurrence generated', async () => {
            await orderService.update(
                occurrenceId,
                orderToDto(await loadForUpdate(occurrenceId)),
            );
            const row = await orderRepo.findOneOrFail({
                where: { id: occurrenceId },
            });
            expect(row.occurrenceState).toEqual(OCCURRENCE_STATES.GENERATED);
        });

        it('a real change promotes it to modified', async () => {
            await orderService.update(
                occurrenceId,
                orderToDto(await loadForUpdate(occurrenceId), {
                    note: 'edited by occurrence test',
                }),
            );
            const row = await orderRepo.findOneOrFail({
                where: { id: occurrenceId },
            });
            expect(row.occurrenceState).toEqual(OCCURRENCE_STATES.MODIFIED);
            expect(row.note).toEqual('edited by occurrence test');
            // the cloner's fields survive the edit
            expect(row.occurrenceType).toEqual(OCCURRENCE_TYPES.OCCURRENCE);
            expect(row.templateOrderId).toEqual(template.id);
            expect(row.recurrenceDate).not.toBeNull();
        });

        it('a schedule on an occurrence is INCONSISTENT_STATE', async () => {
            const current = await loadForUpdate(occurrenceId);
            const err: unknown = await orderService
                .update(
                    occurrenceId,
                    orderToDto(current, {
                        recurrenceSchedule: plainToInstance(
                            RecurringOrderScheduleDto,
                            {
                                frequency: 'WEEKLY',
                                interval: 1,
                                startDate: new Date(),
                            },
                        ),
                    }),
                )
                .catch((e: unknown) => e);
            expect(err).toBeInstanceOf(ValidationException);
            expectValidationErrorPayload(
                (err as ValidationException).errors,
                [],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'recurrenceSchedule',
                ]),
            );
            const row = await orderRepo.findOneOrFail({
                where: { id: occurrenceId },
            });
            expect(row.occurrenceType).toEqual(OCCURRENCE_TYPES.OCCURRENCE);
            expect(row.version).toEqual(current.version);
        });
    });

    describe('unfreezing', () => {
        const unfrozen: number[] = [];
        let order: Order;

        beforeAll(async () => {
            writeHooks.onUnfrozen(async (o) => {
                unfrozen.push(o.id);
            });
            order = await orderService.create(
                newOrderDto({
                    recipient: `${P}-unfreeze`,
                    fulfillmentDate: new Date('2026-02-01'),
                    fulfillmentType: 'pickup',
                    categoryId: categories[0].id,
                    locationId: fixtureLocationId,
                    isFrozen: true,
                    orderedItems: [singleRow(singleItems[0])],
                }),
            );
        });

        afterAll(async () => {
            await orderRepo.delete(order.id);
        });

        it('an echoed update of a frozen order emits nothing', async () => {
            await orderService.update(
                order.id,
                orderToDto(await loadForUpdate(order.id)),
            );
            expect(unfrozen).not.toContain(order.id);
        });

        it('unfreezing emits once, after commit', async () => {
            await orderService.update(
                order.id,
                orderToDto(await loadForUpdate(order.id), { isFrozen: false }),
            );
            expect(unfrozen.filter((id) => id === order.id)).toHaveLength(1);

            // already unfrozen: sending false again changes nothing
            await orderService.update(
                order.id,
                orderToDto(await loadForUpdate(order.id), { isFrozen: false }),
            );
            expect(unfrozen.filter((id) => id === order.id)).toHaveLength(1);
        });
    });

    // test findAll()
    it('should find seeded order in findAll search by recipient', async () => {
        const serviceResult = await orderService.findAll({
            search: orders[3].recipient,
            limit: 100,
        });
        expect(serviceResult).not.toBeNull();
        const found = serviceResult?.items.find((o) => o.id === orders[3].id);
        expect(found).toBeDefined();
        expect(
            serviceResult?.items.every((o) =>
                o.recipient
                    .toLowerCase()
                    .includes(orders[3].recipient.toLowerCase()),
            ),
        ).toBe(true);
    });

    // test findAll() with search by menuItem name
    it('should find seeded order in findAll search by menuItem name', async () => {
        const oi = orderMenuItems.find(
            (i) => i.menuItem.name === singleItems[0].name,
        );
        if (!oi) throw new Error('order line with menu item name required');
        const needle = oi.menuItem.name;

        const serviceResult = await orderService.findAll({
            search: needle,
            limit: 100,
            relations: [
                'orderedItems',
                'orderedItems.menuItem',
                'orderedItems.containerOrderMenuItems',
                'orderedItems.containerOrderMenuItems.containedMenuItem',
                'orderedItems.containerOrderMenuItems.containedItemSize',
            ],
        });
        expect(serviceResult).not.toBeNull();
        const found = serviceResult?.items.find(
            (o) => o.id === oi.parentOrder.id,
        );
        expect(found).toBeDefined();
        expect(
            serviceResult?.items.every(
                (o) =>
                    o.recipient.toLowerCase().includes(needle.toLowerCase()) ||
                    o.orderedItems?.some((line) =>
                        line.menuItem?.name
                            ?.toLowerCase()
                            .includes(needle.toLowerCase()),
                    ),
            ),
        ).toBe(true);
    });

    // test findAll() with filter by category
    it('should find seeded orders in findAll filtered by category', async () => {
        const category = categories[0];
        const serviceResult = await orderService.findAll({
            filters: [`category=${category.id}`],
            relations: ['category'],
            limit: 100,
        });
        expect(serviceResult).not.toBeNull();
        const found = serviceResult?.items.find(
            (o) => o.category?.id === category.id,
        );
        expect(found).toBeDefined();
        expect(
            serviceResult?.items.every((o) => o.category?.id === category.id),
        ).toBe(true);
    });

    // test findAll() with filter by isFrozen
    it('should find all orders with filter by isFrozen', async () => {
        const serviceResult = await orderService.findAll({
            filters: ['isFrozen=false'],
            limit: 100,
        });
        expect(serviceResult).not.toBeNull();
        const found = serviceResult?.items.find((o) => o.id === orders[0].id);
        expect(found).toBeDefined();
        expect(serviceResult?.items.every((o) => !o.isFrozen)).toBe(true);
    });

    // test findAll() with filter by fulfillmentType
    it('should find seeded order in findAll filtered by fulfillmentType', async () => {
        const target = orders.find((o) => o.fulfillmentType === 'pickup');
        if (!target) throw new Error('no pickup order seeded');

        const serviceResult = await orderService.findAll({
            filters: ['fulfillmentType=pickup'],
            limit: 100,
        });
        expect(serviceResult).not.toBeNull();
        const found = serviceResult?.items.find((o) => o.id === target.id);
        expect(found).toBeDefined();
        expect(
            serviceResult?.items.every((o) => o.fulfillmentType === 'pickup'),
        ).toBe(true);
    });

    // test findAll() by applyDate with startDate and endDate
    it('should find seeded orders in findAll by applyDate with startDate and endDate', async () => {
        const dates = orders.map((o) => o.fulfillmentDate.getTime());
        const sDate = new Date(Math.min(...dates) - 1000 * 60 * 60 * 24);
        const eDate = new Date(Math.max(...dates) + 1000 * 60 * 60 * 24);

        const serviceResult = await orderService.findAll({
            startDate: sDate.toISOString(),
            endDate: eDate.toISOString(),
            dateBy: 'fulfillmentDate',
            limit: 100,
        });
        expect(serviceResult).not.toBeNull();
        const found = serviceResult?.items.find((o) => o.id === orders[0].id);
        expect(found).toBeDefined();
        expect(
            serviceResult?.items.every(
                (o) => o.fulfillmentDate >= sDate && o.fulfillmentDate <= eDate,
            ),
        ).toBe(true);
    });

    // test findOne()
    it('should find one order with relations', async () => {
        const serviceResult = await orderService.findOne(orders[0].id, [
            'category',
            'orderedItems',
        ]);
        expect(serviceResult).not.toBeNull();
        expect(serviceResult?.id).toEqual(orders[0].id);
        expect(serviceResult?.category).toBeDefined();
        expect(Array.isArray(serviceResult?.orderedItems)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(orderService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    //  --- Test recurring order schedule via order service ---
    it('should create a recurring order schedule', async () => {
        const ros_dto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek: [1],
            startDate: new Date(),
        });

        const menuItem = singleItems[0];
        const category = categories[0];

        const orderDto = newOrderDto({
            recipient: `${P}-ros-create-recipient`,
            fulfillmentDate: new Date(
                new Date().setDate(new Date().getDate() + 3),
            ),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            locationId: fixtureLocationId,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: menuItem.id,
                    sizeId: menuItem.sizes[0].id,
                    quantity: 1,
                }),
            ],
            recurrenceSchedule: ros_dto,
        });

        await dataSource.transaction(async (manager) => {
            const result = await orderService.createEntityForTest(
                orderDto,
                manager,
            );
            expect(result).not.toBeNull();
            expect(result?.id).toBeDefined();
            expect(result.recurrenceSchedule?.id).toBeDefined();
            const occCount = await manager.count(Order, {
                where: {
                    templateOrderId: result.id,
                    occurrenceType: OCCURRENCE_TYPES.OCCURRENCE,
                    occurrenceState: OCCURRENCE_STATES.GENERATED,
                },
            });
            expect(occCount).toBeGreaterThan(0);
            testCtx.addCleanupFunction(async () => {
                await orderRepo.delete({ templateOrderId: result.id });
                await orderRepo.delete(result.id);
            });
        });
    });

    describe('recurring order schedule lifecycle (a single nullable child)', () => {
        let template: Order;
        let scheduleId: number;

        const scheduleOf = (orderId: number) =>
            recurringOrderScheduleRepo.findOne({
                where: { order: { id: orderId } },
            });

        afterAll(async () => {
            if (!template) return;
            await orderRepo.delete({ templateOrderId: template.id });
            await orderRepo.delete(template.id);
        });

        it('creates the schedule from an object', async () => {
            const startDate = new Date();
            startDate.setDate(startDate.getDate() + 1);
            startDate.setHours(12, 0, 0, 0);
            template = await orderService.create(
                newOrderDto({
                    recipient: `${P}-schedule-chain`,
                    fulfillmentDate: startDate,
                    fulfillmentType: 'pickup',
                    categoryId: categories[0].id,
                    locationId: fixtureLocationId,
                    orderedItems: [singleRow(singleItems[0])],
                    recurrenceSchedule: plainToInstance(
                        RecurringOrderScheduleDto,
                        {
                            frequency: 'WEEKLY',
                            interval: 1,
                            daysOfWeek: [1],
                            startDate,
                        },
                    ),
                }),
            );

            const schedule = await scheduleOf(template.id);
            if (!schedule) throw new Error('schedule not created');
            scheduleId = schedule.id;
            expect(schedule.rrule).toContain('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO');
            expect(schedule.locationId).toEqual(fixtureLocationId);
            expect(schedule.timezone).toEqual('America/New_York');

            // the recurrence fields are derived from the schedule
            const row = await orderRepo.findOneOrFail({
                where: { id: template.id },
            });
            expect(row.occurrenceType).toEqual(OCCURRENCE_TYPES.TEMPLATE);
            expect(row.recurrenceDate?.getTime()).toEqual(startDate.getTime());
            expect(row.occurrenceState).toBeNull();
            expect(row.templateOrderId).toBeNull();
        });

        it('updates the schedule in place when it is sent again', async () => {
            const loaded = await loadForUpdate(template.id);
            if (!loaded.recurrenceSchedule) throw new Error('no schedule');
            const newStart = new Date(loaded.recurrenceSchedule.startDate);
            newStart.setDate(newStart.getDate() + 7);
            await orderService.update(
                template.id,
                orderToDto(loaded, {
                    recurrenceSchedule: recurringOrderScheduleToDto(
                        loaded.recurrenceSchedule,
                        {
                            frequency: 'MONTHLY',
                            interval: 2,
                            daysOfWeek: [2],
                            startDate: newStart,
                        },
                    ),
                }),
            );
            // the anchor follows the schedule's start date
            expect(
                (
                    await orderRepo.findOneOrFail({
                        where: { id: template.id },
                    })
                ).recurrenceDate?.getTime(),
            ).toEqual(newStart.getTime());

            const schedule = await scheduleOf(template.id);
            expect(schedule?.id).toEqual(scheduleId);
            if (!schedule) throw new Error('schedule missing');
            const echoed = recurringOrderScheduleToDto(schedule);
            expect(echoed.frequency).toEqual('MONTHLY');
            expect(echoed.interval).toEqual(2);
            expect(echoed.daysOfWeek).toEqual([2]);
            expect(
                await recurringOrderScheduleRepo.count({
                    where: { order: { id: template.id } },
                }),
            ).toEqual(1);
        });

        it('removes the schedule with null, which makes the template a plain order', async () => {
            await orderService.update(
                template.id,
                orderToDto(await loadForUpdate(template.id), {
                    recurrenceSchedule: null,
                }),
            );

            expect(
                await recurringOrderScheduleRepo.findOne({
                    where: { id: scheduleId },
                }),
            ).toBeNull();
            const row = await orderRepo.findOneOrFail({
                where: { id: template.id },
            });
            expect(row.occurrenceType).toBeNull();
            expect(row.recurrenceDate).toBeNull();
        });
    });

    describe('recurring order schedule cascade', () => {
        it('should delete an order and also delete the recurring order schedule', async () => {
            const ros_dto = plainToInstance(RecurringOrderScheduleDto, {
                frequency: 'WEEKLY',
                interval: 1,
                daysOfWeek: [1],
                startDate: new Date(),
            });
            const createDto = newOrderDto({
                recipient: `${P}-cascade-delete-recipient`,
                fulfillmentDate: new Date(
                    new Date().setDate(new Date().getDate() + 3),
                ),
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                locationId: fixtureLocationId,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: singleItems[0].id,
                        sizeId: singleItems[0].sizes[0].id,
                        quantity: 1,
                    }),
                ],
                recurrenceSchedule: ros_dto,
            });

            const created = await orderService.createEntityForTest(
                createDto,
                dataSource.manager,
            );
            const order = await orderRepo.findOneOrFail({
                where: { id: created.id },
                relations: ['recurrenceSchedule'],
            });
            if (!order.recurrenceSchedule)
                throw new Error('order with recurrence schedule not found');
            const savedRecurrenceId = order.recurrenceSchedule.id;

            testCtx.addCleanupFunction(async () => {
                await orderRepo.delete({ templateOrderId: created.id });
                await orderRepo.delete(created.id);
            });

            const removal = await orderService.remove(order.id);
            expect(removal).toBe(true);
            const result = await recurringOrderScheduleRepo.findOne({
                where: { id: savedRecurrenceId },
            });
            expect(result).toBeNull();
        });
    });

    describe('order status', () => {
        let active: Order;
        let cancelled: Order;

        const createOrder = async (recipient: string): Promise<Order> => {
            const dto = newOrderDto({
                recipient,
                fulfillmentDate: new Date('2026-03-01'),
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                locationId: fixtureLocationId,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: singleItems[0].id,
                        sizeId: singleItems[0].sizes[0].id,
                        quantity: 1,
                    }),
                ],
            });
            let order!: Order;
            await dataSource.transaction(async (manager) => {
                order = await orderService.createEntityForTest(dto, manager);
            });
            return order;
        };

        afterAll(async () => {
            const ids = [active, cancelled].filter(Boolean).map((o) => o.id);
            if (ids.length) {
                await orderMenuItemRepo.delete({
                    parentOrder: { id: In(ids) },
                });
                await orderRepo.delete(ids);
            }
        });

        it('defaults new orders to ACTIVE', async () => {
            active = await createOrder(`${P}-status-active`);
            cancelled = await createOrder(`${P}-status-cancelled`);
            const row = await orderRepo.findOneOrFail({
                where: { id: active.id },
            });
            expect(row.status).toEqual(ORDER_STATUSES.ACTIVE);
        });

        it('update sets status to CANCELLED', async () => {
            const order = await loadForUpdate(cancelled.id);
            const dto = orderToDto(order, {
                status: ORDER_STATUSES.CANCELLED,
            });
            const result = await orderService.update(order.id, dto);
            expect(result.status).toEqual(ORDER_STATUSES.CANCELLED);
            const row = await orderRepo.findOneOrFail({
                where: { id: cancelled.id },
            });
            expect(row.status).toEqual(ORDER_STATUSES.CANCELLED);
        });

        it('default findAll excludes cancelled orders and includes active ones', async () => {
            const result = await orderService.findAll({
                search: `${P}-status-`,
                limit: 100,
            });
            const ids = result.items.map((o) => o.id);
            expect(ids).toContain(active.id);
            expect(ids).not.toContain(cancelled.id);
        });

        it('findAll with a status filter returns cancelled orders', async () => {
            const result = await orderService.findAll({
                search: `${P}-status-`,
                filters: [`status=${ORDER_STATUSES.CANCELLED}`],
                limit: 100,
            });
            const ids = result.items.map((o) => o.id);
            expect(ids).toContain(cancelled.id);
            expect(ids).not.toContain(active.id);
        });
    });

    describe('order lifecycle', () => {
        let order: Order;

        it('should create', async () => {
            const dto = newOrderDto({
                recipient: `${P}-lifecycle-recipient`,
                fulfillmentDate: new Date('2026-03-01'),
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                locationId: fixtureLocationId,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: singleItems[0].id,
                        sizeId: singleItems[0].sizes[0].id,
                        quantity: 1,
                    }),
                ],
            });
            await dataSource.transaction(async (manager) => {
                order = await orderService.createEntityForTest(dto, manager);
            });
            expect(order.id).toBeDefined();
        });

        it('should remove', async () => {
            const deleteResult = await orderService.remove(order.id);
            expect(deleteResult).toBe(true);
            await expect(orderService.findOne(order.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    describe('location scoping (inherited from LocationScopedServiceBase)', () => {
        it('create stamps the DTO location on the order and its lines', async () => {
            const dto = newOrderDto({
                recipient: `${P}-scoping-recipient`,
                fulfillmentDate: new Date('2026-04-01'),
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                locationId: fixtureLocationId,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: singleItems[0].id,
                        sizeId: singleItems[0].sizes[0].id,
                        quantity: 1,
                    }),
                ],
            });

            const created = await orderService.create(dto);
            expect(created.locationId).toBe(fixtureLocationId);
            expect(created.orderedItems?.[0].locationId).toBe(
                fixtureLocationId,
            );
            await orderRepo.delete(created.id);
        });

        it('findOne returns the row to a non-owner assigned to its location', async () => {
            requestContext.setContext({
                isOwner: false,
                locations: [{ locationId: fixtureLocationId, roles: [] }],
            });
            const result = await orderService.findOne(orders[0].id);
            expect(result.id).toBe(orders[0].id);
        });

        it("findOne rejects a non-admin caller not assigned to the order's location, isOwner bypasses that check", async () => {
            requestContext.setContext({
                isOwner: false,
                locations: [],
            });
            await expect(orderService.findOne(orders[0].id)).rejects.toThrow(
                NotFoundException,
            );

            setAdminContext();
            const result = await orderService.findOne(orders[0].id);
            expect(result.id).toBe(orders[0].id);
        });
    });
});
