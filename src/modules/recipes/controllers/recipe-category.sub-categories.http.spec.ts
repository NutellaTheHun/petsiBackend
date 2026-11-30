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
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';

const P = `t${Date.now()}`;

/**
 * Recipe sub-categories over HTTP: the sub-category row DTO shape, the
 * index-keyed error tree (and its logged path), and the read-only, uncached
 * sub-category routes.
 */
describe('recipe category sub-categories (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;

    let categoryRepo: Repository<RecipeCategory>;
    let subCategoryRepo: Repository<RecipeSubCategory>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let seeded: Awaited<ReturnType<RecipeTestUtil['seedSubCategories']>>;
    const createdCategoryIds: number[] = [];

    async function postCategory(name: string, subCategories: object[]) {
        const res = await request(app.getHttpServer())
            .post('/recipe-categories')
            .send({ businessId: business.id, name, subCategories });
        if (res.status === 201) {
            createdCategoryIds.push((res.body as RecipeCategory).id);
        }
        return res;
    }

    const subCategoriesOf = (categoryId: number) =>
        subCategoryRepo.find({
            where: { parentCategory: { id: categoryId } },
            order: { id: 'ASC' },
        });

    const echo = (s: RecipeSubCategory) => ({ id: s.id, name: s.name });

    function validationErrors(res: request.Response): ValidationErrorResponse {
        return (
            res.body as {
                details: { validationErrors: ValidationErrorResponse };
            }
        ).details.validationErrors;
    }

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule();
        const testingUtil = module.get(RecipeTestUtil);

        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        seeded = await testingUtil.seedSubCategories(P, business.id);

        // not about access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        if (createdCategoryIds.length) {
            await categoryRepo.delete(createdCategoryIds);
        }
        await subCategoryRepo.delete(seeded.subCategories.map((s) => s.id));
        await categoryRepo.delete(seeded.categories.map((c) => c.id));
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('accepts swagger-shaped rows: create without ids, then update by id and add', async () => {
        const created = await postCategory(`${P}-shape-category`, [
            { name: `${P}-shape-a` },
            { name: `${P}-shape-b` },
        ]);
        expect(created.status).toBe(201);
        const category = created.body as RecipeCategory;
        const [first] = await subCategoriesOf(category.id);

        const res = await request(app.getHttpServer())
            .put(`/recipe-categories/${category.id}`)
            .send({
                businessId: category.businessId,
                name: category.name,
                version: category.version,
                subCategories: [
                    { ...echo(first), name: `${P}-shape-a-renamed` },
                    { name: `${P}-shape-c` },
                ],
            });
        expect(res.status).toBe(200);
        const stored = await subCategoriesOf(category.id);
        expect(stored).toHaveLength(2);
        expect(stored.find((s) => s.id === first.id)?.name).toBe(
            `${P}-shape-a-renamed`,
        );
    });

    it('a row missing name is 400 INVALID_REQUEST', async () => {
        const res = await postCategory(`${P}-missing-name`, [
            { name: `${P}-ok` },
            {},
        ]);
        expect(res.status).toBe(400);
        const body = res.body as {
            code: string;
            details: { fields: string[] };
        };
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details.fields).toContain('subCategories.1.name');
    });

    it('returns the index-keyed error tree and logs the db id of an existing row', async () => {
        const category = seeded.categories[0];
        const current = await subCategoriesOf(category.id);
        expect(current).toHaveLength(2);

        const res = await request(app.getHttpServer())
            .put(`/recipe-categories/${category.id}`)
            .send({
                businessId: category.businessId,
                name: category.name,
                version: category.version,
                subCategories: [
                    echo(current[0]),
                    { ...echo(current[1]), name: category.name },
                    // sub3 belongs to category B
                    echo(seeded.subCategories[2]),
                ],
            });

        expect(res.status).toBe(400);
        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
        const errors = validationErrors(res);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'subCategories', index: 1 }],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'name',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'subCategories', index: 2 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
        // the response identifies rows by index only, never by db id
        const entries = errors.nestedErrors?.subCategories ?? [];
        expect(entries.map((e) => e.index)).toEqual([1, 2]);
        expect(entries.every((e) => e.id === undefined)).toBe(true);
        expect(JSON.stringify(res.body)).not.toContain(`"id":${current[1].id}`);

        // CONFLICTING_VALUES is user-caused (not logged); INVALID_REFERENCE is
        // logged, with the row's index and the db id it carried
        const warns = logger.logs.filter((l) => l.level === 'warn');
        expect(warns).toHaveLength(1);
        expect(warns[0].payload).toEqual(
            expect.objectContaining({
                source: 'business',
                errors: [
                    expect.objectContaining({
                        path: `subCategories[2](id=${seeded.subCategories[2].id})`,
                        code: 'INVALID_REFERENCE',
                    }),
                ],
            }),
        );

        // nothing was written
        expect(await subCategoriesOf(category.id)).toEqual(current);
    });

    it.each([
        ['post', '/recipe-sub-categories'],
        ['put', '/recipe-sub-categories/:id'],
        ['delete', '/recipe-sub-categories/:id'],
    ] as const)('sub-category %s %s is 404', async (method, path) => {
        const sub = seeded.subCategories[3];
        const res = await request(app.getHttpServer())
            [method](path.replace(':id', String(sub.id)))
            .send({
                name: `${P}-via-child-route`,
                parentCategoryId: seeded.categories[1].id,
                businessId: business.id,
            });
        expect(res.status).toBe(404);
        expect(
            await subCategoryRepo.findOne({ where: { id: sub.id } }),
        ).toEqual(expect.objectContaining({ name: sub.name }));
    });

    it('sub-category reads reflect a parent write straight away (not cached)', async () => {
        const created = await postCategory(`${P}-uncached-category`, [
            { name: `${P}-uncached-sub` },
        ]);
        const category = created.body as RecipeCategory;
        const [sub] = await subCategoriesOf(category.id);
        const server = app.getHttpServer() as App;

        const before = await request(server).get(
            `/recipe-sub-categories/${sub.id}`,
        );
        expect((before.body as RecipeSubCategory).name).toBe(
            `${P}-uncached-sub`,
        );

        const put = await request(server)
            .put(`/recipe-categories/${category.id}`)
            .send({
                businessId: category.businessId,
                name: category.name,
                version: category.version,
                subCategories: [{ ...echo(sub), name: `${P}-uncached-new` }],
            });
        expect(put.status).toBe(200);

        const after = await request(server).get(
            `/recipe-sub-categories/${sub.id}`,
        );
        expect((after.body as RecipeSubCategory).name).toBe(
            `${P}-uncached-new`,
        );

        await request(server)
            .put(`/recipe-categories/${category.id}`)
            .send({
                businessId: category.businessId,
                name: category.name,
                subCategories: [],
                version: (put.body as RecipeCategory).version,
            });
        const gone = await request(server).get(
            `/recipe-sub-categories/${sub.id}`,
        );
        expect(gone.status).toBe(404);
    });
});
