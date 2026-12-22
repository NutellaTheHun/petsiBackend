import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { rrulestr } from 'rrule';
import {
    DataSource,
    EntityManager,
    QueryFailedError,
    Repository,
} from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { OrderContainerItemRowDto } from '../dto/order-container-item/order-container-item-row.dto';
import { OrderMenuItemRowDto } from '../dto/order-menu-item/order-menu-item-row.dto';
import { OrderDto } from '../dto/order/order.dto';
import {
    ORDER_DTO_RELATIONS,
    orderToDto,
} from '../utils/entity-transformers/order.dto.transformer';
import { newOrderDto } from '../utils/order-testing.util';
import { RecurringOrderScheduleDto } from '../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { Order } from '../entities/order.entity';
import { OCCURRENCE_STATES, OCCURRENCE_TYPES } from '../utils/occurence-types';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderTestingUtil } from '../utils/order-testing.util';
import { OrderRecurrenceService } from './order-recurrence.service';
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
}

class TestableOrderRecurrenceService extends OrderRecurrenceService {
    async generateRecurringOrdersForTest(): Promise<void> {
        return this.generateRecurringOrders();
    }
    async handleTemplateOrderUpdateForTest(
        templateOrder: Order,
    ): Promise<void> {
        return this.handleTemplateOrderUpdate(templateOrder.id);
    }
    async handleTemplateFulfillmentDateForTest(
        templateOrder: Order,
    ): Promise<void> {
        return this.handleTemplateFulfillmentDate(templateOrder);
    }
    async cloneTemplateToOccurenceForTest(
        templateOrder: Order,
        occurenceDate: Date,
    ): Promise<Order> {
        return Promise.resolve(
            this.cloneTemplateToOccurence(templateOrder, occurenceDate),
        );
    }
    async ensureGeneratedOrdersForTest(
        templateOrder: Order,
        horizonDate: Date,
    ): Promise<void> {
        return this.ensureGeneratedOrders(templateOrder, horizonDate);
    }
    async removeFutureGeneratedOrdersForTest(
        templateOrder: Order,
        startDate: Date,
    ): Promise<void> {
        return this.removeFutureGeneratedOrders(templateOrder, startDate);
    }
    nextOccurenceForTest(rrule: string, startDate: Date): Date {
        return this.nextOccurence(rrule, startDate);
    }
}

const P = `t${Date.now()}`;

describe('OrderRecurrenceService', () => {
    let testingUtil: OrderTestingUtil;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;

    let recurrenceService: TestableOrderRecurrenceService;

    let orderRepo: Repository<Order>;
    let orderService: TestableOrderService;

    let categoryRepo: Repository<OrderCategory>;
    let menuItemRepo: Repository<MenuItem>;
    let menuItemContainerItemRepo: Repository<MenuItemContainerItem>;
    let menuItemCategoryRepo: Repository<MenuItemCategory>;
    let menuItemSizeRepo: Repository<MenuItemSize>;

    let categories: OrderCategory[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let containerLines: MenuItemContainerItem[];
    let menuItemCategories: MenuItemCategory[];
    let menuItemSizes: MenuItemSize[];

    const linesFor = (menuItemId: number, sizeId: number) =>
        containerLines.filter(
            (l) =>
                l.parentMenuItem.id === menuItemId &&
                l.parentItemSize.id === sizeId,
        );

    const registerTemplateCleanup = (templateId: number) => {
        testCtx.addCleanupFunction(async () => {
            await orderRepo.delete({ templateOrderId: templateId });
            await orderRepo.delete(templateId);
        });
    };

    beforeAll(async () => {
        jest.setTimeout(120000);
        const module: TestingModule = await getOrdersTestingModule({
            orderServiceClass: TestableOrderService,
            orderRecurrenceServiceClass: TestableOrderRecurrenceService,
        });
        dataSource = module.get(DataSource);

        testingUtil = module.get<OrderTestingUtil>(OrderTestingUtil);

        recurrenceService = module.get(OrderRecurrenceService);
        orderService = module.get(OrderService);

        orderRepo = module.get(getRepositoryToken(Order));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        menuItemContainerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        menuItemCategoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        menuItemSizeRepo = module.get(getRepositoryToken(MenuItemSize));
        const requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });

        ({ categories } = await testingUtil.seedCategories(P));
        ({
            singleItems,
            fixedContainerItems,
            varContainerItems,
            containerLines,
            menuItemCategories,
            menuItemSizes,
        } = await testingUtil.seedMenuItems(P));
    }, 120000);

    afterAll(async () => {
        await menuItemContainerItemRepo.delete(containerLines.map((l) => l.id));
        await menuItemRepo.delete(
            [...singleItems, ...fixedContainerItems, ...varContainerItems].map(
                (i) => i.id,
            ),
        );
        await menuItemSizeRepo.delete(menuItemSizes.map((s) => s.id));
        await menuItemCategoryRepo.delete(menuItemCategories.map((c) => c.id));
        await categoryRepo.delete(categories.map((c) => c.id));
    }, 120000);

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('should return the next occurence date from rrule', () => {
        const rrule =
            'DTSTART:20120201T093000Z\nRRULE:FREQ=WEEKLY;INTERVAL=5;UNTIL=20130130T230000Z;BYDAY=MO,FR';
        const startDate = new Date('2012-02-01');
        const expectedNextOccurence = new Date(Date.UTC(2012, 1, 3, 9, 30, 0));
        const nextOccurence = recurrenceService.nextOccurenceForTest(
            rrule,
            startDate,
        );
        expect(nextOccurence).toEqual(expectedNextOccurence);
    });

    it('should return the next monthly occurence after startDate', () => {
        const rrule =
            'DTSTART:20260101T120000Z\nRRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=15';
        const startDate = new Date(Date.UTC(2026, 0, 1));
        const next = recurrenceService.nextOccurenceForTest(rrule, startDate);
        expect(next.getUTCMonth()).toBe(0);
        expect(next.getUTCDate()).toBe(15);
    });

    it('should handle the template fulfillment date: weekly past fulfillment advances to next occurence', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const past = new Date();
        past.setDate(past.getDate() - 10);
        const daysOfWeek = [past.getDay()];

        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate: past,
        });

        const dto = newOrderDto({
            recipient: `${P}-weekly-past`,
            fulfillmentDate: past,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const before = templateOrder.fulfillmentDate.getTime();
        const expected = recurrenceService.nextOccurenceForTest(
            templateOrder.recurrenceSchedule.rrule,
            startOfDayLocal(new Date()),
        );

        await recurrenceService.handleTemplateFulfillmentDateForTest(
            templateOrder,
        );

        expect(templateOrder.fulfillmentDate.getTime()).not.toBe(before);
        expect(templateOrder.fulfillmentDate.getTime()).toBe(
            expected.getTime(),
        );
    });

    it('the cron advancing a template bumps its version, and new occurrences start at version 1', async () => {
        const mi = singleItems[0];
        const past = new Date();
        past.setDate(past.getDate() - 10);
        past.setHours(12, 0, 0, 0);

        const created = await orderService.create(
            newOrderDto({
                recipient: `${P}-cron-bump`,
                fulfillmentDate: past,
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: mi.id,
                        sizeId: mi.sizes[0].id,
                        quantity: 1,
                    }),
                ],
                recurrenceSchedule: plainToInstance(RecurringOrderScheduleDto, {
                    frequency: 'WEEKLY',
                    interval: 1,
                    daysOfWeek: [past.getDay()],
                    startDate: past,
                }),
            }),
        );
        registerTemplateCleanup(created.id);
        expect(created.version).toBe(1);

        await recurrenceService.generateRecurringOrdersForTest();

        const template = await orderRepo.findOneOrFail({
            where: { id: created.id },
        });
        expect(template.version).toBe(2);
        expect(template.fulfillmentDate.getTime()).toBeGreaterThan(
            startOfDayLocal(new Date()).getTime() - 1,
        );
        // the anchor stays the schedule's start date
        expect(template.recurrenceDate?.getTime()).toBe(past.getTime());

        const occurrences = await orderRepo.find({
            where: { templateOrderId: created.id },
        });
        expect(occurrences.length).toBeGreaterThan(0);
        expect(occurrences.every((o) => o.version === 1)).toBe(true);

        // a second run has nothing to advance: no further bump
        await recurrenceService.generateRecurringOrdersForTest();
        expect(
            (await orderRepo.findOneOrFail({ where: { id: created.id } }))
                .version,
        ).toBe(2);
    });

    it('should handle the template fulfillment date: weekly future fulfillment unchanged', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const future = new Date();
        future.setDate(future.getDate() + 7);
        const daysOfWeek = [future.getDay()];

        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate: future,
        });

        const dto = newOrderDto({
            recipient: `${P}-weekly-future`,
            fulfillmentDate: future,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const before = templateOrder.fulfillmentDate.getTime();
        await recurrenceService.handleTemplateFulfillmentDateForTest(
            templateOrder,
        );
        expect(templateOrder.fulfillmentDate.getTime()).toBe(before);
    });

    it('should handle the template fulfillment date: monthly past fulfillment advances to next month', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const startDate = new Date();
        startDate.setMonth(startDate.getMonth() - 2);
        startDate.setDate(1);
        startDate.setHours(12, 0, 0, 0);

        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'MONTHLY',
            interval: 1,
            dayOfMonth: 1,
            startDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-monthly-past`,
            fulfillmentDate: startDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const expected = recurrenceService.nextOccurenceForTest(
            templateOrder.recurrenceSchedule.rrule,
            startOfDayLocal(new Date()),
        );
        await recurrenceService.handleTemplateFulfillmentDateForTest(
            templateOrder,
        );

        expect(templateOrder.fulfillmentDate.getTime()).toBe(
            expected.getTime(),
        );
    });

    it('should handle the template fulfillment date: monthly future fulfillment unchanged', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const startDate = new Date();
        startDate.setMonth(startDate.getMonth() + 1);
        startDate.setDate(28);

        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'MONTHLY',
            interval: 1,
            dayOfMonth: 28,
            startDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-monthly-future`,
            fulfillmentDate: startDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const before = templateOrder.fulfillmentDate.getTime();
        await recurrenceService.handleTemplateFulfillmentDateForTest(
            templateOrder,
        );
        expect(templateOrder.fulfillmentDate.getTime()).toBe(before);
    });

    it('should clone the template order to the occurence date with new line item graphs', async () => {
        const cat = categories[0];
        const mi = fixedContainerItems[0];
        const menuItemSize = mi.sizes[0];
        const validContainerItems = linesFor(mi.id, menuItemSize.id);

        const containedItem = validContainerItems[0];

        const startDate = new Date(Date.UTC(2026, 5, 10, 12, 0, 0));
        const daysOfWeek = [startDate.getUTCDay()];

        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-clone-template`,
            fulfillmentDate: startDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: menuItemSize.id,
                    quantity: 1,
                    containerItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            menuItemId: containedItem.containedMenuItem.id,
                            sizeId: containedItem.containedItemSize.id,
                            quantity: containedItem.quantity,
                        }),
                    ],
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: [
                'recurrenceSchedule',
                'orderedItems',
                'orderedItems.containerOrderMenuItems',
                'category',
            ],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const occurenceDate = recurrenceService.nextOccurenceForTest(
            templateOrder.recurrenceSchedule.rrule,
            startDate,
        );
        const clonedOrder =
            await recurrenceService.cloneTemplateToOccurenceForTest(
                templateOrder,
                occurenceDate,
            );

        expect(clonedOrder.fulfillmentDate.getTime()).toEqual(
            occurenceDate.getTime(),
        );
        expect(clonedOrder.occurrenceType).toEqual(OCCURRENCE_TYPES.OCCURRENCE);
        expect(clonedOrder.occurrenceState).toEqual(
            OCCURRENCE_STATES.GENERATED,
        );
        expect(clonedOrder.templateOrderId).toEqual(templateOrder.id);
        expect(clonedOrder.recurrenceSchedule).toBeNull();
        expect(clonedOrder.recurrenceDate?.getTime()).toEqual(
            occurenceDate.getTime(),
        );
        expect(clonedOrder.recipient).toEqual(templateOrder.recipient);
        expect(clonedOrder.fulfillmentType).toEqual(
            templateOrder.fulfillmentType,
        );
        if (!clonedOrder.category || !templateOrder.category)
            throw new Error('category not found');
        expect(clonedOrder.category.id).toEqual(templateOrder.category.id);

        if (!clonedOrder.orderedItems || !templateOrder.orderedItems)
            throw new Error('ordered items not found');
        expect(clonedOrder.orderedItems.length).toEqual(
            templateOrder.orderedItems.length,
        );
        expect(clonedOrder.orderedItems[0].id).not.toEqual(
            templateOrder.orderedItems[0].id,
        );
        const c0 = clonedOrder.orderedItems[0].containerOrderMenuItems?.[0];
        const t0 = templateOrder.orderedItems[0].containerOrderMenuItems?.[0];
        if (c0 && t0) {
            expect(c0.id).not.toEqual(t0.id);
            expect(c0.quantity).toEqual(t0.quantity);
        }
    });

    it('should ensure generated orders for weekly template up to horizon', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const startDate = new Date();
        startDate.setHours(12, 0, 0, 0);
        const daysOfWeek = [startDate.getDay()];

        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-ensure-generated`,
            fulfillmentDate: startDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule', 'orderedItems'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const horizonDate = new Date(startDate);
        horizonDate.setDate(horizonDate.getDate() + 45);

        const rrule = templateOrder.recurrenceSchedule.rrule;
        const rule = rrulestr(rrule);
        const anchor =
            templateOrder.recurrenceDate ?? templateOrder.fulfillmentDate;
        let expected = 0;
        let next: Date | null = rule.after(anchor, false);
        while (next && next.getTime() <= horizonDate.getTime()) {
            const skipTemplateSlot = sameCalendarDayLocal(
                next,
                templateOrder.fulfillmentDate,
            );
            if (!skipTemplateSlot) {
                expected += 1;
            }
            next = rule.after(next, false);
        }

        await recurrenceService.ensureGeneratedOrdersForTest(
            templateOrder,
            horizonDate,
        );

        const generatedOrders = await orderRepo.find({
            where: {
                templateOrderId: templateOrder.id,
                occurrenceState: OCCURRENCE_STATES.GENERATED,
            },
        });
        expect(generatedOrders.length).toEqual(expected);
    });

    it('generateRecurringOrders should fill horizon for all template orders like ensureGeneratedOrders', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const startDate = new Date();
        startDate.setHours(12, 0, 0, 0);
        const daysOfWeek = [startDate.getDay()];

        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-generate-cron-path`,
            fulfillmentDate: startDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);

        let templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule', 'orderedItems'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');
        await recurrenceService.handleTemplateFulfillmentDateForTest(
            templateOrder,
        );
        templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule', 'orderedItems'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const horizon = addDays(startOfDayLocal(new Date()), 45);
        const rrule = templateOrder.recurrenceSchedule.rrule;
        const rule = rrulestr(rrule);
        const anchor =
            templateOrder.recurrenceDate ?? templateOrder.fulfillmentDate;
        let expected = 0;
        let next: Date | null = rule.after(anchor, false);
        while (next && next.getTime() <= horizon.getTime()) {
            const skipTemplateSlot = sameCalendarDayLocal(
                next,
                templateOrder.fulfillmentDate,
            );
            if (!skipTemplateSlot) {
                expected += 1;
            }
            next = rule.after(next, false);
        }

        await recurrenceService.generateRecurringOrdersForTest();

        const generatedOrders = await orderRepo.find({
            where: {
                templateOrderId: templateOrder.id,
                occurrenceState: OCCURRENCE_STATES.GENERATED,
            },
        });
        expect(generatedOrders.length).toEqual(expected);
    });

    it('the cron never creates two orders for the same template and recurrence date', async () => {
        const mi = singleItems[0];
        const startDate = new Date();
        startDate.setHours(12, 0, 0, 0);

        const created = await orderService.createEntityForTest(
            newOrderDto({
                recipient: `${P}-cron-unique`,
                fulfillmentDate: startDate,
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: mi.id,
                        sizeId: mi.sizes[0].id,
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
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);

        const occurrences = () =>
            orderRepo.find({ where: { templateOrderId: created.id } });

        await recurrenceService.generateRecurringOrdersForTest();
        const first = await occurrences();
        await recurrenceService.generateRecurringOrdersForTest();
        const second = await occurrences();

        expect(first.length).toBeGreaterThan(0);
        expect(second.map((o) => o.id).sort()).toEqual(
            first.map((o) => o.id).sort(),
        );
        const dates = second.map((o) => o.recurrenceDate!.getTime());
        expect(new Set(dates).size).toBe(dates.length);

        // The table enforces it too: (templateOrderId, recurrenceDate) is unique
        await expect(
            orderRepo.insert({
                recipient: `${P}-cron-unique-dupe`,
                fulfillmentDate: first[0].fulfillmentDate,
                fulfillmentType: 'pickup',
                isFrozen: false,
                templateOrderId: created.id,
                recurrenceDate: first[0].recurrenceDate,
            }),
        ).rejects.toThrow(QueryFailedError);
    });

    it('should remove future GENERATED occurences from startDate and keep MODIFIED', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const startDate = new Date();
        startDate.setHours(12, 0, 0, 0);
        const daysOfWeek = [startDate.getDay()];
        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-remove-future`,
            fulfillmentDate: startDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 1,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule', 'orderedItems'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const horizon = new Date(startDate);
        horizon.setDate(horizon.getDate() + 21);
        await recurrenceService.ensureGeneratedOrdersForTest(
            templateOrder,
            horizon,
        );

        const all = await orderRepo.find({
            where: {
                templateOrderId: templateOrder.id,
                occurrenceType: OCCURRENCE_TYPES.OCCURRENCE,
            },
        });
        expect(all.length).toBeGreaterThan(0);

        const future = all
            .filter(
                (o) =>
                    o.recurrenceDate &&
                    o.recurrenceDate.getTime() >= startDate.getTime(),
            )
            .sort((a, b) =>
                a.recurrenceDate!.getTime() > b.recurrenceDate!.getTime()
                    ? 1
                    : -1,
            );
        const toModify = future[future.length - 1];
        await orderRepo.update(
            { id: toModify.id },
            { occurrenceState: OCCURRENCE_STATES.MODIFIED },
        );

        await recurrenceService.removeFutureGeneratedOrdersForTest(
            templateOrder,
            startDate,
        );

        const remaining = await orderRepo.find({
            where: { templateOrderId: templateOrder.id },
        });
        const generated = remaining.filter(
            (o) => o.occurrenceState === OCCURRENCE_STATES.GENERATED,
        );
        const modified = remaining.find((o) => o.id === toModify.id);
        expect(generated.length).toEqual(0);
        expect(modified?.occurrenceState).toEqual(OCCURRENCE_STATES.MODIFIED);
    });

    it('materializes occurences on template create within the same transaction', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const fulfillmentDate = new Date();
        fulfillmentDate.setHours(12, 0, 0, 0);
        const daysOfWeek = [fulfillmentDate.getDay()];
        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate: fulfillmentDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-on-create-materialize`,
            fulfillmentDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 1,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });

        await dataSource.transaction(async (manager) => {
            const created = await orderService.createEntityForTest(
                dto,
                manager,
            );
            registerTemplateCleanup(created.id);
            const count = await manager.count(Order, {
                where: {
                    templateOrderId: created.id,
                    occurrenceType: OCCURRENCE_TYPES.OCCURRENCE,
                    occurrenceState: OCCURRENCE_STATES.GENERATED,
                },
            });
            expect(count).toBeGreaterThan(0);
        });
    });

    it('does not materialize when template has no recurrence schedule', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const dto = newOrderDto({
            recipient: `${P}-no-schedule-template`,
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 1,
                }),
            ],
            recurrenceSchedule: undefined,
        });

        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const childCount = await orderRepo.count({
            where: { templateOrderId: created.id },
        });
        expect(childCount).toEqual(0);
    });

    it('does not materialize when template has no ordered items', async () => {
        const cat = categories[0];
        const fulfillmentDate = new Date();
        fulfillmentDate.setHours(12, 0, 0, 0);
        const daysOfWeek = [fulfillmentDate.getDay()];
        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate: fulfillmentDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-no-items-template`,
            fulfillmentDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [],
            recurrenceSchedule: recurrenceCreateDto,
        });

        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const childCount = await orderRepo.count({
            where: { templateOrderId: created.id },
        });
        expect(childCount).toEqual(0);
    });

    it('does not create occurence rows for non-template orders', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const dto = newOrderDto({
            recipient: `${P}-plain-order`,
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 1,
                }),
            ],
        });

        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const children = await orderRepo.find({
            where: { templateOrderId: created.id },
        });
        expect(children.length).toEqual(0);
    });

    it('should regenerate occurences after template update via order service', async () => {
        const cat = categories[0];
        const mi = singleItems[0];

        const fulfillmentDate = new Date();
        fulfillmentDate.setHours(12, 0, 0, 0);
        const daysOfWeek = [fulfillmentDate.getDay()];
        const recurrenceCreateDto = plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek,
            startDate: fulfillmentDate,
        });

        const dto = newOrderDto({
            recipient: `${P}-update-regen-test`,
            fulfillmentDate,
            fulfillmentType: 'pickup',
            categoryId: cat.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: mi.id,
                    sizeId: mi.sizes[0].id,
                    quantity: 2,
                }),
            ],
            recurrenceSchedule: recurrenceCreateDto,
        });
        const created = await orderService.createEntityForTest(
            dto,
            dataSource.manager,
        );
        registerTemplateCleanup(created.id);
        const templateOrder = await orderRepo.findOneOrFail({
            where: { id: created.id },
            relations: ['recurrenceSchedule', 'orderedItems'],
        });
        if (!templateOrder.recurrenceSchedule)
            throw new Error('recurrence schedule not found');

        const menuItem = singleItems[1];

        const reloaded = await orderRepo.findOneOrFail({
            where: { id: templateOrder.id },
            relations: ORDER_DTO_RELATIONS,
        });

        const updateDto = orderToDto(reloaded, {
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: menuItem.id,
                    sizeId: menuItem.sizes[0].id,
                    quantity: 1,
                    containerOrderMenuItems: [],
                }),
            ],
        });
        // regeneration runs after the update commits
        await orderService.update(reloaded.id, updateDto);

        const generatedOrders = await orderRepo.find({
            where: {
                templateOrderId: templateOrder.id,
                occurrenceState: OCCURRENCE_STATES.GENERATED,
            },
            relations: ['orderedItems'],
        });
        expect(generatedOrders.length).toBeGreaterThan(0);
        for (const g of generatedOrders) {
            expect(
                g.orderedItems?.some(
                    (i) => i.quantity === 1 && i.menuItem.id === menuItem.id,
                ),
            ).toBe(true);
            expect(g.fulfillmentDate.getTime()).toEqual(
                g.recurrenceDate?.getTime(),
            );
        }
        const dates = generatedOrders.map((g) => g.fulfillmentDate.getTime());
        expect(new Set(dates).size).toEqual(dates.length);
    });
});

function sameCalendarDayLocal(a: Date, b: Date): boolean {
    return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
    );
}

function startOfDayLocal(d: Date): Date {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
}

function addDays(d: Date, n: number): Date {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
}
