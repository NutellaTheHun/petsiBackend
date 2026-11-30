import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RevisionHistoryService } from '../../revision-history/revision-history.service';
import { OrderMenuItemRowDto } from '../dto/order-menu-item/order-menu-item-row.dto';
import { RecurringOrderScheduleDto } from '../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order } from '../entities/order.entity';
import { orderMenuItemToRowDto } from '../utils/entity-transformers/order-menu-item.dto.transformer';
import { orderToDto } from '../utils/entity-transformers/order.dto.transformer';
import { newOrderDto } from '../utils/order-testing.util';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { recurringOrderScheduleToDto } from '../utils/entity-transformers/recurring-order-schedule.dto.transformer';
import { OCCURRENCE_TYPES } from '../utils/occurence-types';
import { ORDER_STATUSES } from '../utils/order-statuses';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderTestingUtil } from '../utils/order-testing.util';
import { OrderController } from './order.controller';

const P = `t${Date.now()}`;

describe('order revision history (controller)', () => {
    let module: TestingModule;
    let controller: OrderController;
    let orderRepo: Repository<Order>;
    let categoryRepo: Repository<OrderCategory>;
    let orderMenuItemRepo: Repository<OrderMenuItem>;
    let menuItemRepo: Repository<MenuItem>;
    let menuItemContainerItemRepo: Repository<MenuItemContainerItem>;
    let menuItemCategoryRepo: Repository<MenuItemCategory>;
    let menuItemSizeRepo: Repository<MenuItemSize>;

    let categories: OrderCategory[];
    let orders: Order[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let containerLines: MenuItemContainerItem[];
    let orderMenuItems: OrderMenuItem[];
    let menuItemCategories: MenuItemCategory[];
    let menuItemSizes: MenuItemSize[];
    let fixtureLocationId: number;
    let requestContext: TestRequestContextService;

    const createdOrderIds: number[] = [];

    beforeAll(async () => {
        module = await getOrdersTestingModule({ mockRevisionHistory: false });
        const testingUtil = module.get<OrderTestingUtil>(OrderTestingUtil);

        controller = module.get<OrderController>(OrderController);
        orderRepo = module.get(getRepositoryToken(Order));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        orderMenuItemRepo = module.get(getRepositoryToken(OrderMenuItem));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        menuItemContainerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        menuItemCategoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        menuItemSizeRepo = module.get(getRepositoryToken(MenuItemSize));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
        fixtureLocationId = await testingUtil.getDefaultLocationId();
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });

        ({
            categories,
            orders,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            containerLines,
            orderMenuItems,
            menuItemCategories,
            menuItemSizes,
        } = await testingUtil.seedOrderMenuItems(P));
    });

    afterAll(async () => {
        if (createdOrderIds.length) {
            await orderRepo.delete(createdOrderIds);
        }
        await orderMenuItemRepo.delete(orderMenuItems.map((i) => i.id));
        await orderRepo.delete(orders.map((o) => o.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await menuItemContainerItemRepo.delete(containerLines.map((l) => l.id));
        await menuItemRepo.delete(
            [...singleItems, ...fixedContainerItems, ...varContainerItems].map(
                (i) => i.id,
            ),
        );
        await menuItemSizeRepo.delete(menuItemSizes.map((s) => s.id));
        await menuItemCategoryRepo.delete(menuItemCategories.map((c) => c.id));
        await module.close();
    });

    it('creates revisions on create/update and records revert', async () => {
        const rhs = module.get(RevisionHistoryService);
        const cat = categories[0];
        const mi = singleItems[0];

        const dto = newOrderDto({
            recipient: `${P}-revision-history-order`,
            fulfillmentDate: new Date('2026-02-01'),
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            locationId: fixtureLocationId,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
        });

        const created = await controller.createOrderResponse(dto);
        createdOrderIds.push(created.id);
        const afterCreate = await rhs.listRevisions('order', created.id);
        expect(afterCreate.length).toBeGreaterThanOrEqual(1);
        expect(afterCreate[0].revisionNumber).toEqual(1);
        expect(afterCreate[0].changeLog.kind).toEqual('created');

        const row = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: [
                'recurrenceSchedule',
                'orderedItems',
                'orderedItems.menuItem',
                'orderedItems.size',
                'category',
                'orderedItems.containerOrderMenuItems',
                'orderedItems.containerOrderMenuItems.containedMenuItem',
                'orderedItems.containerOrderMenuItems.containedItemSize',
            ],
        });
        const updateDto = orderToDto(row, {
            recipient: `${P}-revision-history-order-v2`,
        });
        await controller.updateOrderResponse(created.id, updateDto);

        const afterUpdate = await rhs.listRevisions('order', created.id);
        expect(afterUpdate.length).toBeGreaterThanOrEqual(2);
        expect(afterUpdate[0].revisionNumber).toEqual(2);
        expect(afterUpdate[0].changeLog.kind).toEqual('updated');

        // cache the current state, so the revert must invalidate it
        expect(
            (await controller.findOneOrderResponse(created.id)).recipient,
        ).toEqual(`${P}-revision-history-order-v2`);

        const beforeRevert = await orderRepo.findOneOrFail({
            where: { id: created.id },
        });
        const reverted = await controller.revertOrder(created.id, 1);
        expect(reverted.recipient).toEqual(`${P}-revision-history-order`);
        // a revert bumps the version: a PUT with the pre-revert one conflicts
        expect(reverted.version).toBe(beforeRevert.version + 1);
        await expect(
            controller.updateOrderResponse(
                created.id,
                // the revert recreated the items (new ids): send none
                orderToDto(row, {
                    orderedItems: [],
                    version: beforeRevert.version,
                }),
            ),
        ).rejects.toThrow(VersionConflictException);
        expect(
            (await controller.findOneOrderResponse(created.id)).recipient,
        ).toEqual(`${P}-revision-history-order`);

        const afterRevert = await rhs.listRevisions('order', created.id);
        expect(afterRevert[0].revisionNumber).toEqual(3);
        expect(afterRevert[0].changeLog.kind).toEqual('reverted');
    });

    it('an echoed update writes no revision; a real change writes one with item counts; revert restores the items', async () => {
        const rhs = module.get(RevisionHistoryService);
        const [a, b, c] = singleItems;
        const row = (mi: MenuItem, quantity = 1) =>
            plainToInstance(OrderMenuItemRowDto, {
                menuItemId: mi.id,
                sizeId: mi.sizes[0].id,
                quantity,
                containerOrderMenuItems: [],
            });
        const load = () =>
            orderRepo.findOneOrFail({
                where: { id: created.id },
                relations: [
                    'recurrenceSchedule',
                    'orderedItems',
                    'orderedItems.menuItem',
                    'orderedItems.size',
                    'category',
                    'orderedItems.containerOrderMenuItems',
                    'orderedItems.containerOrderMenuItems.containedMenuItem',
                    'orderedItems.containerOrderMenuItems.containedItemSize',
                ],
            });
        const itemsOf = (o: Order) =>
            o.orderedItems
                .map((i) => [i.menuItem.id, i.quantity])
                .sort((x, y) => x[0] - y[0]);

        const created = await controller.createOrderResponse(
            newOrderDto({
                recipient: `${P}-revision-items-order`,
                fulfillmentDate: new Date('2026-02-01'),
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                locationId: fixtureLocationId,
                orderedItems: [row(a), row(b)],
            }),
        );
        createdOrderIds.push(created.id);

        // an echo (twice, like a repeated Square webhook) bumps the version
        // and writes no revision
        await controller.updateOrderResponse(
            created.id,
            orderToDto(await load()),
        );
        const echoed = await controller.updateOrderResponse(
            created.id,
            orderToDto(await load()),
        );
        expect(echoed.version).toBe(3);
        expect(await rhs.listRevisions('order', created.id)).toHaveLength(1);

        // a updated by id, b left out (removed), c added
        const current = await load();
        const itemA = current.orderedItems.find((i) => i.menuItem.id === a.id)!;
        await controller.updateOrderResponse(
            created.id,
            orderToDto(current, {
                orderedItems: [
                    { ...orderMenuItemToRowDto(itemA), quantity: 5 },
                    row(c, 2),
                ],
            }),
        );

        const revisions = await rhs.listRevisions('order', created.id);
        expect(revisions).toHaveLength(2);
        const { changeLog } = revisions[0];
        expect(changeLog.kind).toEqual('updated');
        expect(changeLog.snapshotVersion).toEqual(2);
        expect(changeLog.changes).toEqual([
            expect.objectContaining({
                op: 'aggregate',
                path: 'orderedItems',
                added: 1,
                removed: 1,
                updated: 1,
            }),
        ]);

        await controller.revertOrder(created.id, 1);
        expect(itemsOf(await load())).toEqual(
            [
                [a.id, 1],
                [b.id, 1],
            ].sort((x, y) => x[0] - y[0]),
        );
    });

    it('records status in the snapshot and restores it on revert', async () => {
        const rhs = module.get(RevisionHistoryService);
        const mi = singleItems[0];

        const dto = newOrderDto({
            recipient: `${P}-revision-status-order`,
            fulfillmentDate: new Date('2026-02-01'),
            fulfillmentType: 'pickup',
            categoryId: categories[0].id,
            locationId: fixtureLocationId,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 1,
                }),
            ],
        });
        const created = await controller.createOrderResponse(dto);
        createdOrderIds.push(created.id);
        expect(created.status).toEqual(ORDER_STATUSES.ACTIVE);

        const row = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: [
                'recurrenceSchedule',
                'orderedItems',
                'orderedItems.menuItem',
                'orderedItems.size',
                'category',
                'orderedItems.containerOrderMenuItems',
                'orderedItems.containerOrderMenuItems.containedMenuItem',
                'orderedItems.containerOrderMenuItems.containedItemSize',
            ],
        });
        await controller.updateOrderResponse(
            created.id,
            orderToDto(row, { status: ORDER_STATUSES.CANCELLED }),
        );

        const v1 = await rhs.getRevisionRow('order', created.id, 1);
        const v2 = await rhs.getRevisionRow('order', created.id, 2);
        expect(v1?.payload.status).toEqual(ORDER_STATUSES.ACTIVE);
        expect(v2?.payload.status).toEqual(ORDER_STATUSES.CANCELLED);

        const reverted = await controller.revertOrder(created.id, 1);
        expect(reverted.status).toEqual(ORDER_STATUSES.ACTIVE);
        const reloaded = await orderRepo.findOneOrFail({
            where: { id: created.id },
        });
        expect(reloaded.status).toEqual(ORDER_STATUSES.ACTIVE);
    });

    it('serves changeLog and payload in detail endpoint', async () => {
        const rhs = module.get(RevisionHistoryService);
        const cat = categories[1];
        const mi = singleItems[1];

        const created = await controller.createOrderResponse(
            newOrderDto({
                recipient: `${P}-revision-detail-order`,
                fulfillmentDate: new Date('2026-02-01'),
                fulfillmentType: 'pickup',
                categoryId: cat.id,
                locationId: fixtureLocationId,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: mi.id,
                        sizeId: mi.sizes[0].id,
                        quantity: 1,
                    }),
                ],
            }),
        );
        createdOrderIds.push(created.id);

        const revisions = await rhs.listRevisions('order', created.id);
        expect(revisions.length).toBeGreaterThanOrEqual(1);

        const rev = await rhs.getRevisionOrThrow(
            'order',
            created.id,
            revisions[0].revisionNumber,
        );
        expect(rev.revisionNumber).toEqual(revisions[0].revisionNumber);
        expect(rev.changeLog).toBeDefined();
        expect(rev.payload).toBeDefined();
    });

    it('blocks revision reads/revert for an order at a location the caller is not assigned to', async () => {
        const cat = categories[1];
        const mi = singleItems[1];

        const created = await controller.createOrderResponse(
            newOrderDto({
                recipient: `${P}-cross-location-order`,
                fulfillmentDate: new Date('2026-02-01'),
                fulfillmentType: 'pickup',
                categoryId: cat.id,
                locationId: fixtureLocationId,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: mi.id,
                        sizeId: mi.sizes[0].id,
                        quantity: 1,
                    }),
                ],
            }),
        );
        createdOrderIds.push(created.id);

        try {
            // Not an owner and no UserLocation assignment for the
            // fixture location.
            requestContext.setContext({
                isOwner: false,
                locations: [],
            });
            await expect(
                controller.listOrderRevisions(created.id),
            ).rejects.toThrow(NotFoundException);
            await expect(
                controller.getOrderRevision(created.id, 1),
            ).rejects.toThrow(NotFoundException);
            await expect(controller.revertOrder(created.id, 1)).rejects.toThrow(
                NotFoundException,
            );
        } finally {
            requestContext.setContext({
                isOwner: true,
                locations: [],
            });
        }
    });

    it('records recurrence schedule changes from the snapshot, and an echoed schedule writes no revision', async () => {
        const rhs = module.get(RevisionHistoryService);
        const load = () =>
            orderRepo.findOneOrFail({
                where: { id: created.id },
                relations: [
                    'recurrenceSchedule',
                    'orderedItems',
                    'orderedItems.menuItem',
                    'orderedItems.size',
                    'category',
                    'orderedItems.containerOrderMenuItems',
                    'orderedItems.containerOrderMenuItems.containedMenuItem',
                    'orderedItems.containerOrderMenuItems.containedItemSize',
                ],
            });
        const startDate = new Date();
        startDate.setDate(startDate.getDate() + 1);
        startDate.setHours(12, 0, 0, 0);

        const created = await controller.createOrderResponse(
            newOrderDto({
                recipient: `${P}-revision-schedule-order`,
                fulfillmentDate: startDate,
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                locationId: fixtureLocationId,
                occurrenceType: OCCURRENCE_TYPES.TEMPLATE,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: singleItems[0].id,
                        sizeId: singleItems[0].sizes[0].id,
                        quantity: 1,
                    }),
                ],
                recurrenceSchedule: plainToInstance(RecurringOrderScheduleDto, {
                    frequency: 'WEEKLY',
                    interval: 1,
                    daysOfWeek: [startDate.getDay()],
                    startDate,
                }),
            }),
        );
        createdOrderIds.push(created.id);
        try {
            // the echoed schedule (sent with the rest of the order) changes nothing
            await controller.updateOrderResponse(
                created.id,
                orderToDto(await load()),
            );
            expect(await rhs.listRevisions('order', created.id)).toHaveLength(
                1,
            );

            const current = await load();
            await controller.updateOrderResponse(
                created.id,
                orderToDto(current, {
                    recurrenceSchedule: recurringOrderScheduleToDto(
                        current.recurrenceSchedule!,
                        { interval: 2 },
                    ),
                }),
            );
            let revisions = await rhs.listRevisions('order', created.id);
            expect(revisions).toHaveLength(2);
            expect(revisions[0].changeLog.changes).toEqual([
                expect.objectContaining({
                    op: 'scalar',
                    path: 'recurrenceSchedule.rrule',
                }),
            ]);

            await controller.updateOrderResponse(
                created.id,
                orderToDto(await load(), { recurrenceSchedule: null }),
            );
            revisions = await rhs.listRevisions('order', created.id);
            expect(revisions).toHaveLength(3);
            expect(revisions[0].changeLog.changes).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ path: 'recurrenceSchedule' }),
                    expect.objectContaining({ path: 'occurrenceType' }),
                ]),
            );
        } finally {
            await orderRepo.delete({ templateOrderId: created.id });
        }
    });
});
