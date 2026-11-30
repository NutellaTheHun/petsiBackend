import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { InventoryItemCategory } from '../../inventory-items/entities/inventory-item-category.entity';
import { InventoryItemVendor } from '../../inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { RecipeIngredientRowDto } from '../dto/recipe-ingredient/recipe-ingredient-row.dto';
import { RecipeDto } from '../dto/recipe/recipe.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe } from '../entities/recipe.entity';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { recipeToDto } from '../utils/entity-transformers/recipe.dto.transformer';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';
import { RecipeService } from './recipe.service';

class TestableRecipeService extends RecipeService {
    async createEntityForTest(
        dto: RecipeDto,
        manager: EntityManager,
    ): Promise<Recipe> {
        return this.createEntity(dto, manager);
    }
    async updateEntityForTest(
        dto: RecipeDto,
        entity: Recipe,
        manager: EntityManager,
    ): Promise<void> {
        return this.updateEntity(dto, manager, entity);
    }
}

const P = `t${Date.now()}`;

describe('recipe service', () => {
    let recipeService: TestableRecipeService;
    let testingUtil: RecipeTestUtil;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;

    let recipeRepo: Repository<Recipe>;
    let categoryRepo: Repository<RecipeCategory>;
    let subCategoryRepo: Repository<RecipeSubCategory>;
    let ingredientRepo: Repository<RecipeIngredient>;
    let invCategoryRepo: Repository<InventoryItemCategory>;
    let invVendorRepo: Repository<InventoryItemVendor>;
    let invItemRepo: Repository<InventoryItem>;
    let businessRepo: Repository<Business>;

    let categories: RecipeCategory[];
    let subCategories: RecipeSubCategory[];
    let recipes: Recipe[];
    let invCategories: InventoryItemCategory[];
    let invVendors: InventoryItemVendor[];
    let invItems: InventoryItem[];
    let ingredients: RecipeIngredient[];
    let business: Business;

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule({
            recipeServiceClass: TestableRecipeService,
        });
        testingUtil = module.get<RecipeTestUtil>(RecipeTestUtil);
        recipeService = module.get<TestableRecipeService>(RecipeService);
        dataSource = module.get(DataSource);

        recipeRepo = module.get(getRepositoryToken(Recipe));
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        ingredientRepo = module.get(getRepositoryToken(RecipeIngredient));
        invCategoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        invVendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        invItemRepo = module.get(getRepositoryToken(InventoryItem));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        ({
            categories,
            subCategories,
            recipes,
            invCategories,
            invVendors,
            invItems,
            ingredients,
        } = await testingUtil.seedIngredients(P, business.id));
    });

    afterAll(async () => {
        await ingredientRepo.delete(ingredients.map((i) => i.id));
        await recipeRepo.delete(recipes.map((r) => r.id));
        await subCategoryRepo.delete(subCategories.map((s) => s.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await invItemRepo.delete(invItems.map((i) => i.id));
        await invVendorRepo.delete(invVendors.map((v) => v.id));
        await invCategoryRepo.delete(invCategories.map((c) => c.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** A recipe's ingredients, by id, with their sources. */
    const ingredientsOf = (recipeId: number) =>
        ingredientRepo.find({
            where: { parentRecipe: { id: recipeId } },
            relations: ['ingredientInventoryItem', 'ingredientRecipe'],
            order: { id: 'ASC' },
        });

    /** Relations `recipeToDto` reads, as `ServiceBase.update` loads them. */
    const DTO_RELATIONS = [
        'producedMenuItem',
        'category',
        'subCategory',
        'ingredients',
        'ingredients.ingredientInventoryItem',
        'ingredients.ingredientRecipe',
    ];

    /** The stored recipe as its full DTO (current version), with `merge` applied. */
    const dtoOf = async (recipeId: number, merge: Partial<RecipeDto> = {}) =>
        recipeToDto(
            await recipeRepo.findOneOrFail({
                where: { id: recipeId },
                relations: DTO_RELATIONS,
            }),
            merge,
        );

    /** A full create DTO in the spec's business, every nullable field null. */
    const newRecipe = (fields: Partial<RecipeDto>) =>
        plainToInstance(RecipeDto, {
            businessId: business.id,
            producedMenuItemId: null,
            batchResultQuantity: null,
            batchResultUnit: null,
            servingSizeQuantity: null,
            servingSizeUnit: null,
            salesPrice: null,
            isIngredient: false,
            categoryId: null,
            subCategoryId: null,
            ingredients: [],
            ...fields,
        });

    const row = (fields: Record<string, unknown>) =>
        plainToInstance(RecipeIngredientRowDto, { unit: 'oz', ...fields });

    describe('recipe lifecycle (ingredients are a full set)', () => {
        let recipe: Recipe;
        /** Ingredient ids as created, in the create request's order. */
        let createdIds: number[];

        it('creates the recipe with its ingredients, returned in incoming order', async () => {
            recipe = await recipeService.create(
                newRecipe({
                    name: `${P}-lifecycle-recipe`,
                    ingredients: [
                        row({
                            ingredientInventoryItemId: invItems[2].id,
                            quantity: 3,
                        }),
                        row({ ingredientRecipeId: recipes[1].id, quantity: 1 }),
                        row({
                            ingredientInventoryItemId: invItems[0].id,
                            quantity: 2,
                            unit: 'lb',
                        }),
                    ],
                }),
            );
            expect(recipe.id).toBeDefined();
            expect(recipe.version).toBe(1);
            expect(recipe.businessId).toBe(business.id);
            expect(recipe.ingredients.map((i) => Number(i.quantity))).toEqual([
                3, 1, 2,
            ]);
            createdIds = recipe.ingredients.map((i) => i.id);

            const stored = await ingredientsOf(recipe.id);
            expect(stored.map((i) => i.id).sort()).toEqual(
                [...createdIds].sort(),
            );
        });

        it('updates kept ingredients by id, creates new rows and deletes the ingredients left out', async () => {
            const [first, second, third] = createdIds;
            const updated = await recipeService.update(
                recipe.id,
                await dtoOf(recipe.id, {
                    ingredients: [
                        // the sub-recipe row switches to an inventory item
                        row({
                            id: second,
                            ingredientInventoryItemId: invItems[1].id,
                            quantity: 7,
                            unit: 'kg',
                        }),
                        row({
                            ingredientInventoryItemId: invItems[3].id,
                            quantity: 4,
                        }),
                        row({
                            id: first,
                            ingredientInventoryItemId: invItems[2].id,
                            quantity: 3,
                        }),
                    ],
                }),
            );
            // an ingredients-only change bumps the root's version
            expect(updated.version).toBe(2);

            const stored = await ingredientsOf(recipe.id);
            expect(stored).toHaveLength(3);
            expect(
                await ingredientRepo.findOne({ where: { id: third } }),
            ).toBeNull();

            const switched = stored.find((i) => i.id === second);
            expect(switched?.ingredientInventoryItem?.id).toBe(invItems[1].id);
            expect(switched?.ingredientRecipe).toBeNull();
            expect(Number(switched?.quantity)).toBe(7);
            expect(switched?.unit).toBe('kg');

            const unchanged = stored.find((i) => i.id === first);
            expect(Number(unchanged?.quantity)).toBe(3);

            const added = stored.find((i) => i.id !== first && i.id !== second);
            expect(added?.ingredientInventoryItem?.id).toBe(invItems[3].id);
        });

        it('applies every top-level field, clearing nullable ones on `null`, and bumps the version', async () => {
            const before = await ingredientsOf(recipe.id);
            const set = await recipeService.update(
                recipe.id,
                await dtoOf(recipe.id, {
                    name: `${P}-lifecycle-recipe-renamed`,
                    batchResultQuantity: 2,
                    batchResultUnit: 'lb',
                    salesPrice: 4.5,
                    categoryId: categories[0].id,
                    subCategoryId: subCategories[0].id,
                }),
            );
            expect(set.version).toBe(3);

            const cleared = await recipeService.update(
                recipe.id,
                await dtoOf(recipe.id, {
                    batchResultQuantity: null,
                    batchResultUnit: null,
                    salesPrice: null,
                    categoryId: null,
                    subCategoryId: null,
                }),
            );
            expect(cleared.version).toBe(4);

            const reloaded = await recipeRepo.findOneOrFail({
                where: { id: recipe.id },
                relations: ['category', 'subCategory'],
            });
            expect(reloaded.name).toBe(`${P}-lifecycle-recipe-renamed`);
            expect(reloaded.batchResultQuantity).toBeNull();
            expect(reloaded.batchResultUnit).toBeNull();
            expect(reloaded.salesPrice).toBeNull();
            expect(reloaded.category).toBeNull();
            expect(reloaded.subCategory).toBeNull();
            // the echoed ingredients are untouched
            expect(await ingredientsOf(recipe.id)).toEqual(before);
        });

        it('a stale version is VERSION_CONFLICT and leaves the recipe and its ingredients untouched', async () => {
            const before = await ingredientsOf(recipe.id);
            await expect(
                recipeService.update(
                    recipe.id,
                    await dtoOf(recipe.id, {
                        name: `${P}-stale`,
                        ingredients: [],
                        version: 3,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await recipeRepo.findOneOrFail({
                where: { id: recipe.id },
            });
            expect(after.name).toBe(`${P}-lifecycle-recipe-renamed`);
            expect(after.version).toBe(4);
            expect(await ingredientsOf(recipe.id)).toEqual(before);
        });

        it('keeps the incoming order on the entity it updates', async () => {
            const loaded = await recipeRepo.findOneOrFail({
                where: { id: recipe.id },
                relations: DTO_RELATIONS,
            });
            const reversed = [
                ...(recipeToDto(loaded).ingredients ?? []),
            ].reverse();
            await dataSource.transaction(async (manager) => {
                await recipeService.updateEntityForTest(
                    recipeToDto(loaded, { ingredients: reversed }),
                    loaded,
                    manager,
                );
                await manager.save(loaded);
            });
            expect(loaded.ingredients.map((i) => i.id)).toEqual(
                reversed.map((r) => r.id),
            );
            expect(await ingredientsOf(recipe.id)).toHaveLength(
                reversed.length,
            );
        });

        it('deletes every ingredient on `ingredients: []`', async () => {
            await recipeService.update(
                recipe.id,
                await dtoOf(recipe.id, { ingredients: [] }),
            );
            expect(await ingredientsOf(recipe.id)).toHaveLength(0);
            expect(
                await recipeRepo.findOne({ where: { id: recipe.id } }),
            ).not.toBeNull();
        });

        it('removes the recipe', async () => {
            await recipeService.remove(recipe.id);
            await expect(recipeService.findOne(recipe.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded recipe in findAll search by recipe name', async () => {
        const result = await recipeService.findAll({
            search: recipes[0].name,
            limit: 100,
        });
        const found = result.items.find((r) => r.id === recipes[0].id);
        expect(found).toBeDefined();
        expect(
            result.items.every((r) =>
                r.name.toLowerCase().includes(recipes[0].name.toLowerCase()),
            ),
        ).toBe(true);
    });

    it('should find seeded recipe in findAll search by ingredient inventory item name', async () => {
        const result = await recipeService.findAll({
            search: invItems[0].name,
            limit: 100,
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });
        const found = result.items.find((r) => r.id === recipes[0].id);
        expect(found).toBeDefined();
        expect(
            result.items.every((r) =>
                r.ingredients?.some(
                    (i) =>
                        i.ingredientInventoryItem?.name
                            ?.toLowerCase()
                            .includes(invItems[0].name.toLowerCase()) ||
                        i.ingredientRecipe?.name
                            ?.toLowerCase()
                            .includes(invItems[0].name.toLowerCase()),
                ),
            ),
        ).toBe(true);
    });

    it('should find seeded recipes in findAll filtered by category', async () => {
        const result = await recipeService.findAll({
            filters: [`category=${categories[0].id}`],
            limit: 100,
        });
        const foundIds = result.items.map((r) => r.id);
        expect(foundIds).toEqual(
            expect.arrayContaining([recipes[0].id, recipes[1].id]),
        );
    });

    it('should find seeded recipe in findAll filtered by sub category', async () => {
        const result = await recipeService.findAll({
            filters: [`subCategory=${subCategories[0].id}`],
            limit: 100,
        });
        const found = result.items.find((r) => r.id === recipes[0].id);
        expect(found).toBeDefined();
        expect(result.items.every((r) => r.id !== recipes[1].id)).toBe(true);
    });

    it('should find one recipe with relations', async () => {
        const result = await recipeService.findOne(recipes[0].id, [
            'category',
            'subCategory',
            'ingredients',
        ]);
        expect(result.id).toEqual(recipes[0].id);
        expect(Array.isArray(result.ingredients)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(recipeService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
