import { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Order } from '../../orders/entities/order.entity';
import { ROLE_MANAGER, ROLE_STAFF } from '../../roles/utils/constants';
import { ReportDefinition } from '../entities/report-definition.entity';
import { getReportsExecutionTestingModule } from '../reports-testing.module';

const P = `t${Date.now()}`;

// Order.locationId has no FK: two fake ids stand for two locations. Reports
// ignore the column.
const LOCATION_ONE = 1;
const LOCATION_TWO = 2;

/**
 * Report runs through the real global guards: every run reads all data, and
 * a management definition is for managers and admins.
 */
describe('report execution (HTTP)', () => {
    let app: INestApplication;
    let definitionRepo: Repository<ReportDefinition>;
    let orderRepo: Repository<Order>;
    let definition: ReportDefinition;
    let orders: Order[];
    let currentUser: TestUser | undefined;

    const userWith = (roles: string[]): TestUser => ({
        isOwner: false,
        locations: [{ locationId: LOCATION_ONE, roles }],
    });

    beforeAll(async () => {
        const module = await getReportsExecutionTestingModule();
        definitionRepo = module.get(getRepositoryToken(ReportDefinition));
        orderRepo = module.get(getRepositoryToken(Order));

        orders = [];
        for (const [name, locationId] of [
            ['one', LOCATION_ONE],
            ['two', LOCATION_TWO],
        ] as const) {
            orders.push(
                await orderRepo.save({
                    recipient: `${P}-${name}`,
                    fulfillmentDate: new Date('2025-01-15T00:00:00.000Z'),
                    fulfillmentType: 'pickup',
                    isFrozen: false,
                    locationId,
                }),
            );
        }
        definition = await definitionRepo.save({
            name: `${P}-management-report`,
            visibility: 'management',
            showHeader: true,
            params: [],
            sections: [
                {
                    type: 'table',
                    order: 1,
                    title: 'Orders',
                    entity: 'orders',
                    columns: [{ fieldKey: 'recipient' }],
                    filters: [
                        {
                            source: 'fixed',
                            field: 'recipient',
                            operator: 'LIKE',
                            value: `${P}-%`,
                        },
                    ],
                },
            ],
        });

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await definitionRepo.delete(definition.id);
        await orderRepo.delete(orders.map((o) => o.id));
        await app.close();
    });

    beforeEach(() => {
        currentUser = undefined;
    });

    const run = (params: Record<string, unknown> = {}) =>
        request(app.getHttpServer())
            .post(`/reports/definitions/${definition.id}/execute`)
            .send({ params });

    it('a manager runs a management report over orders at every location', async () => {
        currentUser = userWith([ROLE_MANAGER]);
        const res = await run();
        expect(res.status).toBe(200);
        const rows = (
            res.body as { sections: { rows: { recipient: string }[] }[] }
        ).sections[0].rows;
        expect(rows.map((r) => r.recipient).sort()).toEqual([
            `${P}-one`,
            `${P}-two`,
        ]);
    });

    it('staff get 403 executing a management report', async () => {
        currentUser = userWith([ROLE_STAFF]);
        expect((await run()).status).toBe(403);
    });
});
