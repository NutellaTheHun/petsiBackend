import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { RecipeCategoryDto } from '../dto/recipe-category/recipe-category.dto';
import { RecipeSubCategoryRowDto } from '../dto/recipe-sub-category/recipe-sub-category-row.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe } from '../entities/recipe.entity';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { recipeCategoryToDto } from '../utils/entity-transformers/recipe-category.dto.transformer';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';
import { RecipeCategoryService } from './recipe-category.service';

const P = `t${Date.now()}`;

describe('recipe category service', () => {
    let categoryService: RecipeCategoryService;
    let testUtil: RecipeTestUtil;
    let testCtx: DatabaseTestContext;

    let categoryRepo: Repository<RecipeCategory>;
    let subCategoryRepo: Repository<RecipeSubCategory>;
    let recipeRepo: Repository<Recipe>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: RecipeCategory[];
    let subCategories: RecipeSubCategory[];

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule();

        testUtil = module.get<RecipeTestUtil>(RecipeTestUtil);
        categoryService = module.get(RecipeCategoryService);
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        recipeRepo = module.get(getRepositoryToken(Recipe));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        ({ categories, subCategories } = await testUtil.seedSubCategories(
            P,
            business.id,
        ));
    });

    afterAll(async () => {
        await subCategoryRepo.delete(subCategories.map((s) => s.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** A category's sub-categories, by id. */
    const subCategoriesOf = (categoryId: number) =>
        subCategoryRepo.find({
            where: { parentCategory: { id: categoryId } },
            order: { id: 'ASC' },
        });

    /** The stored category as its full DTO (current version), with `merge` applied. */
    const dtoOf = async (
        categoryId: number,
        merge: Partial<RecipeCategoryDto> = {},
    ) =>
        recipeCategoryToDto(
            await categoryRepo.findOneOrFail({
                where: { id: categoryId },
                relations: ['subCategories'],
            }),
            merge,
        );

    const row = (fields: { id?: number; name: string }) =>
        plainToInstance(RecipeSubCategoryRowDto, fields);

    describe('category lifecycle (sub-categories are a full set)', () => {
        let category: RecipeCategory;
        /** Sub-category ids as created, in the create request's order. */
        let createdIds: number[];

        it('creates the category with its sub-categories, returned in incoming order', async () => {
            category = await categoryService.create(
                plainToInstance(RecipeCategoryDto, {
                    businessId: business.id,
                    name: `${P}-lifecycle-category`,
                    subCategories: [
                        row({ name: `${P}-sub-c` }),
                        row({ name: `${P}-sub-a` }),
                        row({ name: `${P}-sub-b` }),
                    ],
                }),
            );
            expect(category.id).toBeDefined();
            expect(category.version).toBe(1);
            expect(category.businessId).toBe(business.id);
            expect(category.subCategories.map((s) => s.name)).toEqual([
                `${P}-sub-c`,
                `${P}-sub-a`,
                `${P}-sub-b`,
            ]);
            createdIds = category.subCategories.map((s) => s.id);

            const stored = await subCategoriesOf(category.id);
            expect(stored.map((s) => s.id).sort()).toEqual(
                [...createdIds].sort(),
            );
            // each takes the category's business
            expect(stored.every((s) => s.businessId === business.id)).toBe(
                true,
            );
        });

        it('updates kept sub-categories by id, creates new rows and deletes the ones left out', async () => {
            const [first, second, third] = createdIds;
            const updated = await categoryService.update(
                category.id,
                await dtoOf(category.id, {
                    subCategories: [
                        row({ id: second, name: `${P}-sub-a-renamed` }),
                        row({ name: `${P}-sub-new` }),
                        row({ id: first, name: `${P}-sub-c` }),
                    ],
                }),
            );
            // a sub-categories-only change bumps the root's version
            expect(updated.version).toBe(2);

            const stored = await subCategoriesOf(category.id);
            expect(stored).toHaveLength(3);
            const byId = new Map(stored.map((s) => [s.id, s]));
            expect(byId.get(second)?.name).toBe(`${P}-sub-a-renamed`);
            expect(byId.get(first)?.name).toBe(`${P}-sub-c`);
            expect(byId.has(third)).toBe(false);
            const added = stored.find((s) => s.name === `${P}-sub-new`);
            expect(added?.businessId).toBe(business.id);
            expect(
                await subCategoryRepo.findOne({ where: { id: third } }),
            ).toBeNull();
        });

        it('a name change keeps the echoed sub-categories and bumps the version', async () => {
            const before = await subCategoriesOf(category.id);
            const updated = await categoryService.update(
                category.id,
                await dtoOf(category.id, {
                    name: `${P}-lifecycle-category-renamed`,
                }),
            );
            expect(updated.version).toBe(3);
            const reloaded = await categoryRepo.findOneOrFail({
                where: { id: category.id },
            });
            expect(reloaded.name).toBe(`${P}-lifecycle-category-renamed`);
            expect(await subCategoriesOf(category.id)).toEqual(before);
        });

        it('a stale version is VERSION_CONFLICT and leaves the category and its sub-categories untouched', async () => {
            const before = await subCategoriesOf(category.id);
            await expect(
                categoryService.update(
                    category.id,
                    await dtoOf(category.id, {
                        name: `${P}-stale`,
                        subCategories: [],
                        version: 2,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await categoryRepo.findOneOrFail({
                where: { id: category.id },
            });
            expect(after.name).toBe(`${P}-lifecycle-category-renamed`);
            expect(after.version).toBe(3);
            expect(await subCategoriesOf(category.id)).toEqual(before);
        });

        it('deletes every sub-category for []', async () => {
            await categoryService.update(
                category.id,
                await dtoOf(category.id, { subCategories: [] }),
            );
            expect(await subCategoriesOf(category.id)).toHaveLength(0);
        });

        it('should remove category', async () => {
            await categoryService.remove(category.id);
            await expect(categoryService.findOne(category.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('removing a sub-category through its category leaves its recipes with no sub-category', async () => {
        const category = await categoryService.create(
            plainToInstance(RecipeCategoryDto, {
                businessId: business.id,
                name: `${P}-nullify-category`,
                subCategories: [
                    row({ name: `${P}-nullify-keep` }),
                    row({ name: `${P}-nullify-drop` }),
                ],
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await categoryRepo.delete(category.id);
        });
        const [keep, drop] = category.subCategories;

        const recipe = await recipeRepo.save(
            recipeRepo.create({
                name: `${P}-nullify-recipe`,
                businessId: business.id,
                isIngredient: false,
                category: { id: category.id },
                subCategory: { id: drop.id },
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await recipeRepo.delete(recipe.id);
        });

        await categoryService.update(
            category.id,
            await dtoOf(category.id, {
                subCategories: [row({ id: keep.id, name: keep.name })],
            }),
        );

        const reloaded = await recipeRepo.findOneOrFail({
            where: { id: recipe.id },
            relations: ['category', 'subCategory'],
        });
        expect(reloaded.category?.id).toBe(category.id);
        expect(reloaded.subCategory).toBeNull();
        expect(
            await subCategoryRepo.findOne({ where: { id: drop.id } }),
        ).toBeNull();
    });

    it('should find seeded category in findAll results', async () => {
        const result = await categoryService.findAll({ limit: 100 });
        const found = result.items.find((c) => c.id === categories[0].id);
        expect(found).toBeDefined();
    });

    it('should find one category with relations', async () => {
        const result = await categoryService.findOne(categories[0].id, [
            'subCategories',
            'recipes',
        ]);
        expect(result.id).toEqual(categories[0].id);
        expect(Array.isArray(result.subCategories)).toBe(true);
        expect(Array.isArray(result.recipes)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(categoryService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
