import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    ValidationErrorResponse,
} from '../../../common/validation/validation-error';
import {
    createHttpTestApp,
    RecordingLogger,
} from '../../../test/http-test-app';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';
import { menuItemToDto } from '../utils/entity-transformers/menu-item.dto.transfomer';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';

const P = `t${Date.now()}`;

/**
 * Menu item container lines over HTTP: the row DTO shape, the index-keyed
 * error tree (and its logged path), and the read-only, uncached container
 * line routes.
 */
describe('menu item container-menu-items (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;

    let itemRepo: Repository<MenuItem>;
    let lineRepo: Repository<MenuItemContainerItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let seeded: Awaited<ReturnType<MenuItemTestingUtil['seedContainerLines']>>;
    const createdItemIds: number[] = [];

    /** A fixed container's sizes are sizes[2] and sizes[3]; singles have sizes[0] and sizes[1]. */
    const newRow = (singleIdx: number, quantity = 1) => ({
        parentItemSizeId: seeded.sizes[2].id,
        containedMenuItemId: seeded.singleItems[singleIdx].id,
        containedItemSizeId: seeded.sizes[0].id,
        quantity,
    });

    async function postContainer(name: string, containerMenuItems: object[]) {
        const res = await request(app.getHttpServer())
            .post('/menu-items')
            .send({
                businessId: business.id,
                name,
                type: MENU_ITEM_TYPES.CONTAINER,
                categoryId: seeded.categories[0].id,
                sizeIds: [seeded.sizes[2].id, seeded.sizes[3].id],
                variableMaxAmount: null,
                containerMenuItems,
                dynamicProperties: [],
            });
        if (res.status === 201) {
            createdItemIds.push((res.body as MenuItem).id);
        }
        return res;
    }

    const linesOf = (menuItemId: number) =>
        lineRepo.find({
            where: { parentMenuItem: { id: menuItemId } },
            relations: [
                'parentItemSize',
                'containedMenuItem',
                'containedItemSize',
            ],
            order: { id: 'ASC' },
        });

    const echo = (l: MenuItemContainerItem) => ({
        id: l.id,
        parentItemSizeId: l.parentItemSize.id,
        containedMenuItemId: l.containedMenuItem.id,
        containedItemSizeId: l.containedItemSize.id,
        quantity: l.quantity,
    });

    /** PUTs the stored item's full DTO (current version) with `containerMenuItems` replaced. */
    async function putLines(item: MenuItem, containerMenuItems: object[]) {
        const stored = await itemRepo.findOneOrFail({
            where: { id: item.id },
            relations: [
                'category',
                'sizes',
                'containerMenuItems',
                'containerMenuItems.parentItemSize',
                'containerMenuItems.containedMenuItem',
                'containerMenuItems.containedItemSize',
            ],
        });
        return request(app.getHttpServer())
            .put(`/menu-items/${item.id}`)
            .send({ ...menuItemToDto(stored), containerMenuItems });
    }

    function validationErrors(res: request.Response): ValidationErrorResponse {
        return (
            res.body as {
                details: { validationErrors: ValidationErrorResponse };
            }
        ).details.validationErrors;
    }

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        const testingUtil = module.get(MenuItemTestingUtil);

        itemRepo = module.get(getRepositoryToken(MenuItem));
        lineRepo = module.get(getRepositoryToken(MenuItemContainerItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        seeded = await testingUtil.seedContainerLines(P, business.id);

        // not about access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        if (createdItemIds.length) {
            await itemRepo.delete(createdItemIds);
        }
        await lineRepo.delete(seeded.containerLines.map((l) => l.id));
        await itemRepo.delete(
            [
                ...seeded.fixedContainerItems,
                ...seeded.varContainerItems,
                ...seeded.singleItems,
            ].map((i) => i.id),
        );
        await sizeRepo.delete(seeded.sizes.map((s) => s.id));
        await categoryRepo.delete(seeded.categories.map((c) => c.id));
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('accepts swagger-shaped rows: create without ids, then update by id and add', async () => {
        const created = await postContainer(`${P}-shape-container`, [
            newRow(0),
            newRow(1),
        ]);
        expect(created.status).toBe(201);
        const container = created.body as MenuItem;
        const [first] = await linesOf(container.id);

        const res = await putLines(container, [
            { ...echo(first), quantity: 9 },
            newRow(2),
        ]);
        expect(res.status).toBe(200);
        const stored = await linesOf(container.id);
        expect(stored).toHaveLength(2);
        expect(stored.find((l) => l.id === first.id)?.quantity).toBe(9);
    });

    it('a row missing a required field is 400 INVALID_REQUEST', async () => {
        const { quantity: _omitted, ...noQuantity } = newRow(1);
        const res = await postContainer(`${P}-missing-field`, [
            newRow(0),
            noQuantity,
        ]);
        expect(res.status).toBe(400);
        const body = res.body as {
            code: string;
            details: { fields: string[] };
        };
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details.fields).toContain('containerMenuItems.1.quantity');
    });

    it('returns the index-keyed error tree and logs the db id of an existing row', async () => {
        const container = seeded.fixedContainerItems[0];
        const current = await linesOf(container.id);
        expect(current.length).toBeGreaterThan(1);
        const [foreign] = await linesOf(seeded.fixedContainerItems[1].id);

        const res = await putLines(container, [
            echo(current[0]),
            { ...echo(current[1]), quantity: 0 },
            // belongs to another container
            { ...echo(foreign), containedMenuItemId: seeded.singleItems[4].id },
        ]);

        expect(res.status).toBe(400);
        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
        const errors = validationErrors(res);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 1 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 2 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
        // the response identifies rows by index only, never by db id
        const entries = errors.nestedErrors?.containerMenuItems ?? [];
        expect(entries.map((e) => e.index)).toEqual([1, 2]);
        expect(entries.every((e) => e.id === undefined)).toBe(true);
        expect(JSON.stringify(res.body)).not.toContain(`"id":${current[1].id}`);

        // OUT_OF_RANGE is user-caused (not logged); INVALID_REFERENCE is
        // logged, with the row's index and the db id it carried
        const warns = logger.logs.filter((l) => l.level === 'warn');
        expect(warns).toHaveLength(1);
        expect(warns[0].payload).toEqual(
            expect.objectContaining({
                source: 'business',
                errors: [
                    expect.objectContaining({
                        path: `containerMenuItems[2](id=${foreign.id})`,
                        code: 'INVALID_REFERENCE',
                    }),
                ],
            }),
        );

        // nothing was written
        expect(await linesOf(container.id)).toEqual(current);
    });

    it.each([
        ['post', '/menu-item-container-items'],
        ['put', '/menu-item-container-items/:id'],
        ['delete', '/menu-item-container-items/:id'],
    ] as const)('container line %s %s is 404', async (method, path) => {
        const line = seeded.containerLines[seeded.containerLines.length - 1];
        const res = await request(app.getHttpServer())
            [method](path.replace(':id', String(line.id)))
            .send({
                ...newRow(5, 2),
                parentMenuItemId: line.parentMenuItem.id,
            });
        expect(res.status).toBe(404);
        expect(await lineRepo.findOne({ where: { id: line.id } })).toEqual(
            expect.objectContaining({ quantity: line.quantity }),
        );
    });

    it('container line reads reflect a parent write straight away (not cached)', async () => {
        const created = await postContainer(`${P}-uncached-container`, [
            newRow(0, 1),
        ]);
        const container = created.body as MenuItem;
        const [line] = await linesOf(container.id);
        const server = app.getHttpServer() as App;

        const before = await request(server).get(
            `/menu-item-container-items/${line.id}`,
        );
        expect((before.body as MenuItemContainerItem).quantity).toBe(1);

        const put = await putLines(container, [{ ...echo(line), quantity: 4 }]);
        expect(put.status).toBe(200);

        const after = await request(server).get(
            `/menu-item-container-items/${line.id}`,
        );
        expect((after.body as MenuItemContainerItem).quantity).toBe(4);

        await putLines(container, []);
        const gone = await request(server).get(
            `/menu-item-container-items/${line.id}`,
        );
        expect(gone.status).toBe(404);
    });
});
