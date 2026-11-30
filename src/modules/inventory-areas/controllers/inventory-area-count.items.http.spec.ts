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
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { InventoryItemCategory } from '../../inventory-items/entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItemSize } from '../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../../inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';

const P = `t${Date.now()}`;

/**
 * Inventory count items over HTTP: the count row DTO shape, the index-keyed
 * error tree (and its logged path), the read-only, uncached count-item routes,
 * and the inventory-item list cache dropped when a count creates a size.
 */
describe('inventory count items (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;

    let areaRepo: Repository<InventoryArea>;
    let countRepo: Repository<InventoryAreaCount>;
    let areaItemRepo: Repository<InventoryAreaItem>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let packageRepo: Repository<InventoryItemPackage>;
    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;

    let areas: InventoryArea[];
    let seeded: Awaited<
        ReturnType<InventoryAreaTestUtil['seedInventoryItems']>
    >;
    const createdCountIds: number[] = [];

    const server = () => app.getHttpServer() as App;

    /** A row counting items[idx] in its first seeded size (sizes[idx * 2]). */
    const sizeIdRow = (idx: number, fields: Record<string, unknown> = {}) => ({
        countedInventoryItemId: seeded.items[idx].id,
        countedItemSizeId: seeded.sizes[idx * 2].id,
        amount: 1,
        ...fields,
    });

    const newSizeRow = (idx: number, size: Record<string, unknown> = {}) => ({
        countedInventoryItemId: seeded.items[idx].id,
        amount: 1,
        newItemSize: {
            packageId: seeded.packages[0].id,
            unit: 'oz',
            measureAmount: 11,
            cost: null,
            ...size,
        },
    });

    async function postCount(countedInventoryItems: object[]) {
        const res = await request(server())
            .post('/inventory-area-counts')
            .send({
                locationId: areas[0].locationId,
                inventoryAreaId: areas[0].id,
                countedInventoryItems,
            });
        if (res.status === 201) {
            createdCountIds.push((res.body as InventoryAreaCount).id);
        }
        return res;
    }

    /** A full PUT of the count with `countedInventoryItems`, at its stored version. */
    const putCount = async (id: number, countedInventoryItems: object[]) => {
        const { version } = await countRepo.findOneByOrFail({ id });
        return request(server()).put(`/inventory-area-counts/${id}`).send({
            locationId: areas[0].locationId,
            inventoryAreaId: areas[0].id,
            countedInventoryItems,
            version,
        });
    };

    const itemsOf = (countId: number) =>
        areaItemRepo.find({
            where: { parentInventoryCount: { id: countId } },
            relations: ['countedInventoryItem', 'countedItemSize'],
            order: { id: 'ASC' },
        });

    const echo = (i: InventoryAreaItem) => ({
        id: i.id,
        countedInventoryItemId: i.countedInventoryItem.id,
        countedItemSizeId: i.countedItemSize.id,
        amount: i.amount,
    });

    function validationErrors(res: request.Response): ValidationErrorResponse {
        return (
            res.body as {
                details: { validationErrors: ValidationErrorResponse };
            }
        ).details.validationErrors;
    }

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        const testingUtil = module.get(InventoryAreaTestUtil);

        areaRepo = module.get(getRepositoryToken(InventoryArea));
        countRepo = module.get(getRepositoryToken(InventoryAreaCount));
        areaItemRepo = module.get(getRepositoryToken(InventoryAreaItem));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        module
            .get<TestRequestContextService>(RequestContextService)
            .setContext({ isOwner: true, locations: [] });

        // the fixture location shares the stock's business
        ({ areas } = await testingUtil.seedAreas(P));
        seeded = await testingUtil.seedInventoryItems(P);

        // not about access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        if (createdCountIds.length) await countRepo.delete(createdCountIds);
        await sizeRepo
            .createQueryBuilder()
            .delete()
            .where('"inventoryItemId" IN (:...itemIds)', {
                itemIds: seeded.items.map((i) => i.id),
            })
            .execute();
        await itemRepo.delete(seeded.items.map((i) => i.id));
        await packageRepo.delete(seeded.packages.map((p) => p.id));
        await categoryRepo.delete(seeded.categories.map((c) => c.id));
        await vendorRepo.delete(seeded.vendors.map((v) => v.id));
        await areaRepo.delete(areas.map((a) => a.id));
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('accepts swagger-shaped rows: create without ids, then update by id, add and delete', async () => {
        const created = await postCount([
            sizeIdRow(0),
            sizeIdRow(1, { amount: 2 }),
        ]);
        expect(created.status).toBe(201);
        const count = created.body as InventoryAreaCount;
        const [first, second] = await itemsOf(count.id);

        const res = await putCount(count.id, [
            { ...echo(second), amount: 5 },
            newSizeRow(2),
        ]);
        expect(res.status).toBe(200);
        const stored = await itemsOf(count.id);
        expect(stored).toHaveLength(2);
        expect(stored.map((i) => i.id)).not.toContain(first.id);
        expect(stored.find((i) => i.id === second.id)?.amount).toBe(5);
    });

    it.each([
        ['amount', { amount: undefined }],
        ['countedInventoryItemId', { countedInventoryItemId: undefined }],
    ])('a row missing %s is 400 INVALID_REQUEST', async (field, strip) => {
        const res = await postCount([sizeIdRow(0), sizeIdRow(1, strip)]);
        expect(res.status).toBe(400);
        const body = res.body as {
            code: string;
            details: { fields: string[] };
        };
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details.fields).toContain(
            `countedInventoryItems.1.${field}`,
        );
    });

    it('a newItemSize is create-only: an id on it is 400 INVALID_REQUEST', async () => {
        const row = newSizeRow(0);
        const res = await postCount([
            { ...row, newItemSize: { ...row.newItemSize, id: 1 } },
        ]);
        expect(res.status).toBe(400);
        expect((res.body as { code: string }).code).toBe('INVALID_REQUEST');
    });

    it('returns the index-keyed error tree and logs the db id of an existing row', async () => {
        const created = await postCount([sizeIdRow(0), sizeIdRow(1)]);
        const count = created.body as InventoryAreaCount;
        const current = await itemsOf(count.id);

        const res = await putCount(count.id, [
            echo(current[0]),
            // a size of items[0] counted against items[1]
            { ...echo(current[1]), countedItemSizeId: seeded.sizes[0].id },
            sizeIdRow(2, { amount: 0 }),
        ]);

        expect(res.status).toBe(400);
        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
        const errors = validationErrors(res);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'countedInventoryItems', index: 1 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'countedItemSize',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'countedInventoryItems', index: 2 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['amount']),
        );
        // the response identifies rows by index only, never by db id
        const entries = errors.nestedErrors?.countedInventoryItems ?? [];
        expect(entries.map((e) => e.index)).toEqual([1, 2]);
        expect(entries.every((e) => e.id === undefined)).toBe(true);
        expect(JSON.stringify(res.body)).not.toContain(`"id":${current[1].id}`);

        const warns = logger.logs.filter((l) => l.level === 'warn');
        expect(warns).toHaveLength(1);
        expect(warns[0].payload).toEqual(
            expect.objectContaining({
                source: 'business',
                errors: [
                    expect.objectContaining({
                        path: `countedInventoryItems[1](id=${current[1].id})`,
                        code: 'INVALID_REFERENCE',
                        value: seeded.sizes[0].id,
                    }),
                ],
            }),
        );

        // nothing was written
        expect(await itemsOf(count.id)).toEqual(current);
    });

    it.each([
        ['post', '/inventory-area-items'],
        ['put', '/inventory-area-items/:id'],
        ['delete', '/inventory-area-items/:id'],
    ] as const)('count item %s %s is 404', async (method, path) => {
        const created = await postCount([sizeIdRow(0)]);
        const [item] = await itemsOf((created.body as InventoryAreaCount).id);
        const res = await request(server())
            [method](path.replace(':id', String(item.id)))
            .send(sizeIdRow(0));
        expect(res.status).toBe(404);
        expect(
            await areaItemRepo.findOne({ where: { id: item.id } }),
        ).not.toBeNull();
    });

    it('count item reads reflect a parent write straight away (not cached)', async () => {
        const created = await postCount([sizeIdRow(0)]);
        const count = created.body as InventoryAreaCount;
        const [item] = await itemsOf(count.id);

        const before = await request(server()).get(
            `/inventory-area-items/${item.id}`,
        );
        expect((before.body as InventoryAreaItem).amount).toBe(1);

        const put = await putCount(count.id, [{ ...echo(item), amount: 7 }]);
        expect(put.status).toBe(200);
        const after = await request(server()).get(
            `/inventory-area-items/${item.id}`,
        );
        expect((after.body as InventoryAreaItem).amount).toBe(7);

        await putCount(count.id, []);
        const gone = await request(server()).get(
            `/inventory-area-items/${item.id}`,
        );
        expect(gone.status).toBe(404);
    });

    it('the inventory-item list reflects a size created by a count straight away', async () => {
        const item = seeded.items[3];
        const sizeIdsInList = async (): Promise<number[]> => {
            const res = await request(server())
                .get('/inventory-items')
                .query({ search: item.name, relations: 'sizes', limit: 100 });
            expect(res.status).toBe(200);
            const found = (res.body as { items: InventoryItem[] }).items.find(
                (i) => i.id === item.id,
            );
            return (found?.sizes ?? [])
                .map((sz) => sz.id)
                .sort((a, b) => a - b);
        };

        const getItem = async (): Promise<InventoryItem> => {
            const res = await request(server()).get(
                `/inventory-items/${item.id}`,
            );
            expect(res.status).toBe(200);
            return res.body as InventoryItem;
        };

        const listed = await sizeIdsInList();
        expect(listed.length).toBeGreaterThan(0);
        const { version } = await getItem();

        // the list is cached: a size written behind the API's back isn't seen
        const sneaked = await sizeRepo.save({
            inventoryItem: { id: item.id },
            package: { id: seeded.packages[1].id },
            unit: 'g',
            measureAmount: 13,
            cost: null,
        } as InventoryItemSize);
        expect(await sizeIdsInList()).toEqual(listed);
        // the item is cached too: a version bumped behind the API's back isn't seen
        await itemRepo.update(item.id, { version: version + 100 });
        expect((await getItem()).version).toBe(version);
        await itemRepo.update(item.id, { version });

        const created = await postCount([newSizeRow(3)]);
        expect(created.status).toBe(201);
        const [counted] = await itemsOf(
            (created.body as InventoryAreaCount).id,
        );

        expect(await sizeIdsInList()).toEqual(
            [...listed, sneaked.id, counted.countedItemSize.id].sort(
                (a, b) => a - b,
            ),
        );
        // the count bumped the item's version and dropped its cached GET
        expect((await getItem()).version).toBe(version + 1);
    });
});
