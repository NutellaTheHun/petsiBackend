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
import { InventoryItemCategory } from '../../inventory-items/entities/inventory-item-category.entity';
import { InventoryItemVendor } from '../../inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe } from '../entities/recipe.entity';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';

const P = `t${Date.now()}`;

/**
 * Recipe ingredients over HTTP: the ingredient row DTO shape, the
 * index-keyed error tree (and its logged path), and the read-only, uncached
 * ingredient routes.
 */
describe('recipe ingredients (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;

    let recipeRepo: Repository<Recipe>;
    let ingredientRepo: Repository<RecipeIngredient>;
    let categoryRepo: Repository<RecipeCategory>;
    let subCategoryRepo: Repository<RecipeSubCategory>;
    let invItemRepo: Repository<InventoryItem>;
    let invCategoryRepo: Repository<InventoryItemCategory>;
    let invVendorRepo: Repository<InventoryItemVendor>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let seeded: Awaited<ReturnType<RecipeTestUtil['seedIngredients']>>;
    const createdRecipeIds: number[] = [];

    /** The nullable recipe fields, all cleared: a full body must send them. */
    const NULL_FIELDS = {
        producedMenuItemId: null,
        batchResultQuantity: null,
        batchResultUnit: null,
        servingSizeQuantity: null,
        servingSizeUnit: null,
        salesPrice: null,
        categoryId: null,
        subCategoryId: null,
    };

    const itemRow = (item: InventoryItem, quantity: number) => ({
        ingredientInventoryItemId: item.id,
        quantity,
        unit: 'oz',
    });

    async function postRecipe(name: string, ingredients: object[]) {
        const res = await request(app.getHttpServer())
            .post('/recipes')
            .send({
                ...NULL_FIELDS,
                businessId: business.id,
                name,
                isIngredient: false,
                ingredients,
            });
        if (res.status === 201) {
            createdRecipeIds.push((res.body as Recipe).id);
        }
        return res;
    }

    const ingredientsOf = (recipeId: number) =>
        ingredientRepo.find({
            where: { parentRecipe: { id: recipeId } },
            relations: ['ingredientInventoryItem', 'ingredientRecipe'],
            order: { id: 'ASC' },
        });

    const echo = (i: RecipeIngredient) => ({
        id: i.id,
        ingredientInventoryItemId: i.ingredientInventoryItem?.id ?? null,
        ingredientRecipeId: i.ingredientRecipe?.id ?? null,
        quantity: Number(i.quantity),
        unit: i.unit,
    });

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

        recipeRepo = module.get(getRepositoryToken(Recipe));
        ingredientRepo = module.get(getRepositoryToken(RecipeIngredient));
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        invItemRepo = module.get(getRepositoryToken(InventoryItem));
        invCategoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        invVendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        seeded = await testingUtil.seedIngredients(P, business.id);

        // not about access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        if (createdRecipeIds.length) await recipeRepo.delete(createdRecipeIds);
        await ingredientRepo.delete(seeded.ingredients.map((i) => i.id));
        await recipeRepo.delete(seeded.recipes.map((r) => r.id));
        await subCategoryRepo.delete(seeded.subCategories.map((s) => s.id));
        await categoryRepo.delete(seeded.categories.map((c) => c.id));
        await invItemRepo.delete(seeded.invItems.map((i) => i.id));
        await invVendorRepo.delete(seeded.invVendors.map((v) => v.id));
        await invCategoryRepo.delete(seeded.invCategories.map((c) => c.id));
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('accepts swagger-shaped rows: create without ids, then update by id and add', async () => {
        const [itemA, itemB, itemC] = seeded.invItems;
        const created = await postRecipe(`${P}-shape-recipe`, [
            itemRow(itemA, 1),
            {
                ingredientRecipeId: seeded.recipes[1].id,
                quantity: 2,
                unit: 'lb',
            },
        ]);
        expect(created.status).toBe(201);
        const recipe = created.body as Recipe;
        const current = await ingredientsOf(recipe.id);
        const first = current.find(
            (i) => i.ingredientInventoryItem?.id === itemA.id,
        );
        if (!first) throw new Error('created ingredient not found');

        const res = await request(app.getHttpServer())
            .put(`/recipes/${recipe.id}`)
            .send({
                ...NULL_FIELDS,
                businessId: recipe.businessId,
                version: recipe.version,
                name: recipe.name,
                isIngredient: false,
                ingredients: [
                    { ...echo(first), ingredientInventoryItemId: itemB.id },
                    itemRow(itemC, 3),
                ],
            });
        expect(res.status).toBe(200);
        const stored = await ingredientsOf(recipe.id);
        expect(stored).toHaveLength(2);
        expect(
            stored.find((i) => i.id === first.id)?.ingredientInventoryItem?.id,
        ).toBe(itemB.id);
    });

    it.each([
        [
            'quantity',
            (r: Record<string, unknown>) => ({ ...r, quantity: undefined }),
        ],
        ['unit', (r: Record<string, unknown>) => ({ ...r, unit: undefined })],
    ])('a row missing %s is 400 INVALID_REQUEST', async (field, strip) => {
        const res = await postRecipe(`${P}-missing-${field}`, [
            itemRow(seeded.invItems[0], 1),
            strip(itemRow(seeded.invItems[1], 2)),
        ]);
        expect(res.status).toBe(400);
        const body = res.body as {
            code: string;
            details: { fields: string[] };
        };
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details.fields).toContain(`ingredients.1.${field}`);
    });

    it('returns the index-keyed error tree and logs the db id of an existing row', async () => {
        const recipe = seeded.recipes[0];
        const current = await ingredientsOf(recipe.id);
        expect(current.length).toBeGreaterThanOrEqual(2);

        const res = await request(app.getHttpServer())
            .put(`/recipes/${recipe.id}`)
            .send({
                ...NULL_FIELDS,
                businessId: recipe.businessId,
                version: recipe.version,
                name: recipe.name,
                isIngredient: recipe.isIngredient,
                ingredients: [
                    echo(current[0]),
                    {
                        ...echo(current[1]),
                        ingredientInventoryItemId: 9_999_999,
                        ingredientRecipeId: null,
                    },
                    { ...itemRow(seeded.invItems[4], 1), quantity: 0 },
                ],
            });

        expect(res.status).toBe(400);
        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
        const errors = validationErrors(res);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 1 }],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'ingredientInventoryItem',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 2 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
        // the response identifies rows by index only, never by db id
        const entries = errors.nestedErrors?.ingredients ?? [];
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
                        path: `ingredients[1](id=${current[1].id})`,
                        code: 'REFERENCE_NOT_FOUND',
                        value: 9_999_999,
                    }),
                ],
            }),
        );

        // nothing was written
        expect(await ingredientsOf(recipe.id)).toEqual(current);
    });

    it.each([
        ['post', '/recipe-ingredients'],
        ['put', '/recipe-ingredients/:id'],
        ['delete', '/recipe-ingredients/:id'],
    ] as const)('ingredient %s %s is 404', async (method, path) => {
        const id = seeded.ingredients[0].id;
        const res = await request(app.getHttpServer())
            [method](path.replace(':id', String(id)))
            .send(itemRow(seeded.invItems[0], 1));
        expect(res.status).toBe(404);
        expect(await ingredientRepo.findOne({ where: { id } })).not.toBeNull();
    });

    it('ingredient reads reflect a parent write straight away (not cached)', async () => {
        const created = await postRecipe(`${P}-uncached-recipe`, [
            itemRow(seeded.invItems[0], 1),
        ]);
        const recipe = created.body as Recipe;
        const [ingredient] = await ingredientsOf(recipe.id);
        const server = app.getHttpServer() as App;

        const before = await request(server).get(
            `/recipe-ingredients/${ingredient.id}`,
        );
        expect(Number((before.body as RecipeIngredient).quantity)).toBe(1);

        const put = await request(server)
            .put(`/recipes/${recipe.id}`)
            .send({
                ...NULL_FIELDS,
                businessId: recipe.businessId,
                version: recipe.version,
                name: recipe.name,
                isIngredient: false,
                ingredients: [{ ...echo(ingredient), quantity: 7 }],
            });
        expect(put.status).toBe(200);

        const after = await request(server).get(
            `/recipe-ingredients/${ingredient.id}`,
        );
        expect(Number((after.body as RecipeIngredient).quantity)).toBe(7);

        await request(server)
            .put(`/recipes/${recipe.id}`)
            .send({
                ...NULL_FIELDS,
                businessId: recipe.businessId,
                version: (put.body as Recipe).version,
                name: recipe.name,
                isIngredient: false,
                ingredients: [],
            });
        const gone = await request(server).get(
            `/recipe-ingredients/${ingredient.id}`,
        );
        expect(gone.status).toBe(404);
    });
});
