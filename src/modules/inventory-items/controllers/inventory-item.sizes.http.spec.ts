import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { instanceToPlain } from 'class-transformer';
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
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { inventoryItemToDto } from '../utils/entity-transformers/inventory-item.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';

const P = `t${Date.now()}`;

/**
 * Inventory item sizes over HTTP: the size row DTO shape, the index-keyed
 * error tree (and its logged path), and the read-only, uncached size routes.
 */
describe('inventory item sizes (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;

    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;
    let packageRepo: Repository<InventoryItemPackage>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let seeded: Awaited<ReturnType<InventoryItemTestingUtil['seedSizes']>>;
    const createdItemIds: number[] = [];

    const sizeRow = (pkg: InventoryItemPackage, measureAmount: number) => ({
        packageId: pkg.id,
        unit: 'lb',
        measureAmount,
        cost: 2.5,
    });

    async function postItem(name: string, sizes: object[]) {
        const res = await request(app.getHttpServer())
            .post('/inventory-items')
            .send({
                businessId: business.id,
                name,
                categoryId: null,
                vendorId: null,
                sizes,
            });
        if (res.status === 201) {
            createdItemIds.push((res.body as InventoryItem).id);
        }
        return res;
    }

    const sizesOf = (itemId: number) =>
        sizeRepo.find({
            where: { inventoryItem: { id: itemId } },
            relations: ['package'],
            order: { id: 'ASC' },
        });

    const echo = (s: InventoryItemSize) => ({
        id: s.id,
        packageId: s.package.id,
        unit: s.unit,
        measureAmount: s.measureAmount,
        cost: s.cost === null ? null : Number(s.cost),
    });

    /**
     * The stored item as a full PUT body (its current version), through the
     * entity-to-DTO function, with `overrides` applied. A key set to
     * `undefined` is left out of the JSON.
     */
    const fullBody = async (
        itemId: number,
        overrides: Record<string, unknown> = {},
    ): Promise<Record<string, unknown>> => {
        const stored = await itemRepo.findOneOrFail({
            where: { id: itemId },
            relations: ['sizes', 'sizes.package', 'category', 'vendor'],
        });
        return { ...instanceToPlain(inventoryItemToDto(stored)), ...overrides };
    };

    function validationErrors(res: request.Response): ValidationErrorResponse {
        return (
            res.body as {
                details: { validationErrors: ValidationErrorResponse };
            }
        ).details.validationErrors;
    }

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        const testingUtil = module.get(InventoryItemTestingUtil);

        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        seeded = await testingUtil.seedSizes(P, business.id);

        // not about access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        if (createdItemIds.length) await itemRepo.delete(createdItemIds);
        await sizeRepo.delete(seeded.sizes.map((s) => s.id));
        await itemRepo.delete(seeded.items.map((i) => i.id));
        await packageRepo.delete(seeded.packages.map((p) => p.id));
        await categoryRepo.delete(seeded.categories.map((c) => c.id));
        await vendorRepo.delete(seeded.vendors.map((v) => v.id));
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('accepts swagger-shaped rows: create without ids, then update by id and add', async () => {
        const [pkgA, pkgB, pkgC] = seeded.packages;
        const created = await postItem(`${P}-shape-item`, [
            sizeRow(pkgA, 1),
            { ...sizeRow(pkgB, 2), cost: null },
        ]);
        expect(created.status).toBe(201);
        const item = created.body as InventoryItem;
        const [first] = await sizesOf(item.id);

        const res = await request(app.getHttpServer())
            .put(`/inventory-items/${item.id}`)
            .send(
                await fullBody(item.id, {
                    sizes: [{ ...echo(first), cost: 9 }, sizeRow(pkgC, 3)],
                }),
            );
        expect(res.status).toBe(200);
        expect((res.body as InventoryItem).version).toBe(2);
        const stored = await sizesOf(item.id);
        expect(stored).toHaveLength(2);
        expect(Number(stored.find((s) => s.id === first.id)?.cost)).toBe(9);
    });

    it.each([
        ['unit', (r: Record<string, unknown>) => ({ ...r, unit: undefined })],
        ['cost', (r: Record<string, unknown>) => ({ ...r, cost: undefined })],
        [
            'packageId',
            (r: Record<string, unknown>) => ({ ...r, packageId: undefined }),
        ],
    ])('a row missing %s is 400 INVALID_REQUEST', async (field, strip) => {
        const res = await postItem(`${P}-missing-${field}`, [
            sizeRow(seeded.packages[0], 1),
            strip(sizeRow(seeded.packages[1], 2)),
        ]);
        expect(res.status).toBe(400);
        const body = res.body as {
            code: string;
            details: { fields: string[] };
        };
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details.fields).toContain(`sizes.1.${field}`);
    });

    it('returns the index-keyed error tree and logs the db id of an existing row', async () => {
        const item = await itemRepo.findOneOrFail({
            where: { id: seeded.items[0].id },
        });
        const current = await sizesOf(item.id);

        const res = await request(app.getHttpServer())
            .put(`/inventory-items/${item.id}`)
            .send(
                await fullBody(item.id, {
                    sizes: [
                        echo(current[0]),
                        { ...echo(current[1]), packageId: 9_999_999 },
                        { ...sizeRow(seeded.packages[3], 4), measureAmount: 0 },
                    ],
                }),
            );

        expect(res.status).toBe(400);
        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
        const errors = validationErrors(res);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: 1 }],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'package',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: 2 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'measureAmount',
            ]),
        );
        // the response identifies rows by index only, never by db id
        const entries = errors.nestedErrors?.sizes ?? [];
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
                        path: `sizes[1](id=${current[1].id})`,
                        code: 'REFERENCE_NOT_FOUND',
                        value: 9_999_999,
                    }),
                ],
            }),
        );

        // nothing was written
        expect(await sizesOf(item.id)).toEqual(current);
    });

    it.each([
        ['post', '/inventory-item-sizes'],
        ['put', '/inventory-item-sizes/:id'],
        ['delete', '/inventory-item-sizes/:id'],
    ] as const)('size %s %s is 404', async (method, path) => {
        const id = seeded.sizes[0].id;
        const res = await request(app.getHttpServer())
            [method](path.replace(':id', String(id)))
            .send(sizeRow(seeded.packages[0], 1));
        expect(res.status).toBe(404);
        expect(await sizeRepo.findOne({ where: { id } })).not.toBeNull();
    });

    it('size reads reflect a parent write straight away (not cached)', async () => {
        const created = await postItem(`${P}-uncached-item`, [
            sizeRow(seeded.packages[0], 1),
        ]);
        const item = created.body as InventoryItem;
        const [size] = await sizesOf(item.id);
        const server = app.getHttpServer() as App;

        const before = await request(server).get(
            `/inventory-item-sizes/${size.id}`,
        );
        expect(Number((before.body as InventoryItemSize).cost)).toBe(2.5);

        const put = await request(server)
            .put(`/inventory-items/${item.id}`)
            .send(
                await fullBody(item.id, {
                    sizes: [{ ...echo(size), cost: 7 }],
                }),
            );
        expect(put.status).toBe(200);

        const after = await request(server).get(
            `/inventory-item-sizes/${size.id}`,
        );
        expect(Number((after.body as InventoryItemSize).cost)).toBe(7);

        await request(server)
            .put(`/inventory-items/${item.id}`)
            .send(await fullBody(item.id, { sizes: [] }));
        const gone = await request(server).get(
            `/inventory-item-sizes/${size.id}`,
        );
        expect(gone.status).toBe(404);
    });

    describe('full-entity PUT contract', () => {
        let item: InventoryItem;

        beforeAll(async () => {
            const created = await postItem(`${P}-contract-item`, [
                sizeRow(seeded.packages[0], 1),
            ]);
            expect(created.status).toBe(201);
            item = created.body as InventoryItem;
            expect(item.version).toBe(1);
        });

        const put = (body: object) =>
            request(app.getHttpServer())
                .put(`/inventory-items/${item.id}`)
                .send(body);

        const stored = () =>
            itemRepo.findOneOrFail({
                where: { id: item.id },
                relations: ['sizes', 'category', 'vendor'],
            });

        it.each([
            ['a required field', 'name'],
            ['the immutable business', 'businessId'],
            ['a nullable field', 'categoryId'],
            ['a nullable field', 'vendorId'],
            ['the child array', 'sizes'],
        ])(
            'a PUT missing %s (%s) is 400 INVALID_REQUEST and writes nothing',
            async (_label, field) => {
                const before = await stored();
                const res = await put(
                    await fullBody(item.id, { [field]: undefined }),
                );
                expect(res.status).toBe(400);
                const body = res.body as {
                    code: string;
                    details: { fields: string[] };
                };
                expect(body.code).toBe('INVALID_REQUEST');
                expect(body.details.fields).toContain(field);
                expect(await stored()).toEqual(before);
            },
        );

        it('a PUT without `version` is 400 INVALID_REQUEST', async () => {
            const before = await stored();
            const res = await put(
                await fullBody(item.id, {
                    name: `${P}-no-version`,
                    version: undefined,
                }),
            );
            expect(res.status).toBe(400);
            const body = res.body as {
                code: string;
                details: { fields: string[] };
            };
            expect(body.code).toBe('INVALID_REQUEST');
            expect(body.details.fields).toContain('version');
            expect(await stored()).toEqual(before);
        });

        it('a PUT with a stale version is 409 VERSION_CONFLICT and writes nothing', async () => {
            const current = await fullBody(item.id);
            const fresh = await put({ ...current, name: `${P}-first-writer` });
            expect(fresh.status).toBe(200);
            const before = await stored();

            // a second writer still holding the old version
            const res = await put({
                ...current,
                name: `${P}-second-writer`,
                sizes: [],
            });
            expect(res.status).toBe(409);
            expect((res.body as { code: string }).code).toBe(
                'VERSION_CONFLICT',
            );
            expect(await stored()).toEqual(before);
        });
    });
});
