import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { OrderResponseDto } from '../dto/order/order-response.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { Order } from '../entities/order.entity';
import { OrderRecurrenceService } from '../services/order-recurrence.service';
import { OCCURRENCE_TYPES } from '../utils/occurence-types';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderTestingUtil } from '../utils/order-testing.util';

class TestableOrderRecurrenceService extends OrderRecurrenceService {
    async generateRecurringOrdersForTest(): Promise<void> {
        return this.generateRecurringOrders();
    }
}

const P = `t${Date.now()}`;

/**
 * Recurrence is server-managed: the client sends only the schedule, the four
 * derived fields are rejected in a request and read-only in a response, and a
 * cron advance of a template is visible to a GET cached just before it.
 */
describe('order recurrence (HTTP)', () => {
    let app: INestApplication;
    let locationId: number;
    let recurrenceService: TestableOrderRecurrenceService;

    let orderRepo: Repository<Order>;
    let categoryRepo: Repository<OrderCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let menuItemRepo: Repository<MenuItem>;
    let category: OrderCategory;
    let size: MenuItemSize;
    let menuItem: MenuItem;
    const createdIds: number[] = [];

    /** A template body: weekly on the start date's weekday. */
    const templateBody = (startDate: Date, overrides = {}) => ({
        recipient: `${P}-recipient`,
        fulfillmentDate: startDate.toISOString(),
        fulfillmentType: 'pickup',
        fulfillmentContactName: null,
        deliveryAddress: null,
        phoneNumber: null,
        email: null,
        note: null,
        isFrozen: false,
        status: 'ACTIVE',
        categoryId: category.id,
        locationId,
        orderedItems: [
            {
                menuItemId: menuItem.id,
                sizeId: size.id,
                quantity: 1,
                containerOrderMenuItems: [],
            },
        ],
        recurrenceSchedule: {
            frequency: 'WEEKLY',
            interval: 1,
            daysOfWeek: [startDate.getDay()],
            startDate: startDate.toISOString(),
        },
        ...overrides,
    });

    const daysFromNow = (days: number) => {
        const d = new Date();
        d.setDate(d.getDate() + days);
        d.setHours(12, 0, 0, 0);
        return d;
    };

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule({
            orderRecurrenceServiceClass: TestableOrderRecurrenceService,
        });
        const testingUtil = module.get(OrderTestingUtil);
        locationId = await testingUtil.getDefaultLocationId();
        recurrenceService = module.get(OrderRecurrenceService);

        orderRepo = module.get(getRepositoryToken(Order));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));

        const businessId = await testingUtil.getDefaultBusinessId();
        category = await categoryRepo.save({
            businessId,
            name: `${P}-order-cat`,
        });
        size = await sizeRepo.save({ businessId, name: `${P}-size` });
        menuItem = await menuItemRepo.save({
            businessId,
            name: `${P}-single`,
            type: MENU_ITEM_TYPES.SINGLE,
            sizes: [size],
        });

        const currentUser: TestUser = {
            isOwner: false,
            locations: [{ locationId, roles: ['staff'] }],
        };
        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        for (const id of createdIds) {
            await orderRepo.delete({ templateOrderId: id });
            await orderRepo.delete(id);
        }
        await menuItemRepo.delete(menuItem.id);
        await sizeRepo.delete(size.id);
        await categoryRepo.delete(category.id);
        await app.close();
    });

    const postTemplate = async (startDate: Date) => {
        const res = await request(app.getHttpServer())
            .post('/orders')
            .send(templateBody(startDate));
        expect(res.status).toBe(201);
        const body = res.body as OrderResponseDto;
        createdIds.push(body.id);
        return body;
    };

    it('rejects each derived recurrence field in the request', async () => {
        for (const [field, value] of [
            ['occurrenceType', 'TEMPLATE'],
            ['occurrenceState', 'GENERATED'],
            ['templateOrderId', 1],
            ['recurrenceDate', new Date().toISOString()],
        ] as const) {
            const res = await request(app.getHttpServer())
                .post('/orders')
                .send(templateBody(daysFromNow(1), { [field]: value }));

            expect(res.status).toBe(400);
            expect(res.body).toMatchObject({
                code: 'INVALID_REQUEST',
                details: { fields: [field] },
            });
        }
    });

    it('returns the derived fields: a template anchored at the schedule start', async () => {
        const startDate = daysFromNow(1);
        const body = await postTemplate(startDate);

        expect(body).toMatchObject({
            occurrenceType: OCCURRENCE_TYPES.TEMPLATE,
            occurrenceState: null,
            templateOrderId: null,
            recurrenceDate: startDate.toISOString(),
        });
    });

    it('a GET after a cron advance returns the new version, though cached just before', async () => {
        const created = await postTemplate(daysFromNow(-10));
        const path = `/orders/${created.id}`;

        const first = await request(app.getHttpServer()).get(path);
        expect(first.status).toBe(200);
        expect((first.body as OrderResponseDto).version).toBe(1);

        await recurrenceService.generateRecurringOrdersForTest();

        const second = await request(app.getHttpServer()).get(path);
        expect(second.status).toBe(200);
        const advanced = second.body as OrderResponseDto;
        expect(advanced.version).toBe(2);
        expect(new Date(advanced.fulfillmentDate).getTime()).toBeGreaterThan(
            new Date(created.fulfillmentDate).getTime(),
        );
    });
});
