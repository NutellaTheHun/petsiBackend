import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppUnit } from '../../../common/units';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { InventoryItemCategory } from '../../inventory-items/entities/inventory-item-category.entity';
import { InventoryItemVendor } from '../../inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import {
    DRY_A,
    DRY_C,
    FOOD_A,
    FOOD_B,
    OTHER_A,
    OTHER_B,
    OTHER_C,
} from '../../inventory-items/utils/constants';
import { InventoryItemTestingUtil } from '../../inventory-items/utils/inventory-item-testing.util';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe } from '../entities/recipe.entity';
import * as CONSTANT from './constants';

@Injectable()
export class RecipeTestUtil {
    private initCategory = false;
    private initSubCategory = false;
    private initRecipe = false;
    private initIngredient = false;

    constructor(
        private readonly inventoryItemTestUtil: InventoryItemTestingUtil,

        @InjectRepository(RecipeIngredient)
        private readonly ingredientRepo: Repository<RecipeIngredient>,

        @InjectRepository(RecipeCategory)
        private readonly categoryRepo: Repository<RecipeCategory>,

        @InjectRepository(RecipeSubCategory)
        private readonly subCategoryRepo: Repository<RecipeSubCategory>,

        @InjectRepository(Recipe)
        private readonly recipeRepo: Repository<Recipe>,

        @InjectRepository(InventoryItem)
        private readonly inventoryItemRepo: Repository<InventoryItem>,
    ) {}

    /**
     * Recipes and their categories and sub-categories belong to a business.
     * Fixture helpers that aren't about business partitioning default to the
     * inventory util's fixture business (fixed name, reused across runs,
     * never deleted), so legacy-seeded recipes and the inventory items they
     * use as ingredients are in the same business. Specs that test
     * partitioning seed their own business with `seedBusiness` and pass its
     * id.
     */
    public async getDefaultBusinessId(): Promise<number> {
        return this.inventoryItemTestUtil.getDefaultBusinessId();
    }

    private async recipeByName(
        name: string,
        businessId: number,
    ): Promise<Recipe> {
        return this.recipeRepo.findOneOrFail({ where: { name, businessId } });
    }

    private async categoryByName(
        name: string,
        businessId: number,
    ): Promise<RecipeCategory> {
        return this.categoryRepo.findOneOrFail({
            where: { name, businessId },
        });
    }

    /**
     * Dependencies: InventoryItems, Recipe
     * @returns
     */
    public async getTestRecipeIngredientEntities(
        testContext: DatabaseTestContext,
    ): Promise<RecipeIngredient[]> {
        await this.inventoryItemTestUtil.initInventoryItemTestDatabase(
            testContext,
        );
        await this.initRecipeTestingDatabase(testContext);

        const businessId = await this.getDefaultBusinessId();
        const specs: {
            item?: string;
            recipe?: string;
            quantity: number;
            parent: string;
            unit: AppUnit;
        }[] = [
            { item: FOOD_A, quantity: 0.5, parent: CONSTANT.REC_A, unit: 'oz' },
            { item: DRY_A, quantity: 1.0, parent: CONSTANT.REC_A, unit: 'lb' },
            { item: OTHER_B, quantity: 1.5, parent: CONSTANT.REC_B, unit: 'g' },
            {
                item: FOOD_B,
                quantity: 2,
                parent: CONSTANT.REC_B,
                unit: 'fl-oz',
            },
            {
                recipe: CONSTANT.REC_B,
                quantity: 2.5,
                parent: CONSTANT.REC_C,
                unit: 'l',
            },
            {
                item: OTHER_C,
                quantity: 2.75,
                parent: CONSTANT.REC_C,
                unit: 'gal',
            },
            { item: FOOD_B, quantity: 3, parent: CONSTANT.REC_D, unit: 'kg' },
            { item: FOOD_A, quantity: 3.5, parent: CONSTANT.REC_D, unit: 'g' },
            { item: OTHER_B, quantity: 10, parent: CONSTANT.REC_E, unit: 'lb' },
            {
                item: OTHER_C,
                quantity: 10.5,
                parent: CONSTANT.REC_E,
                unit: 'cup',
            },
            {
                item: DRY_C,
                quantity: 10.75,
                parent: CONSTANT.REC_F,
                unit: 'Tbs',
            },
            {
                item: OTHER_A,
                quantity: 15,
                parent: CONSTANT.REC_F,
                unit: 'tsp',
            },
        ];

        const ingredients: RecipeIngredient[] = [];
        for (const spec of specs) {
            ingredients.push(
                this.ingredientRepo.create({
                    ingredientInventoryItem: spec.item
                        ? await this.inventoryItemRepo.findOneOrFail({
                              where: { name: spec.item, businessId },
                          })
                        : null,
                    ingredientRecipe: spec.recipe
                        ? await this.recipeByName(spec.recipe, businessId)
                        : null,
                    parentRecipe: await this.recipeByName(
                        spec.parent,
                        businessId,
                    ),
                    quantity: spec.quantity,
                    unit: spec.unit,
                }),
            );
        }
        return ingredients;
    }

    /**
     * Dependencies: None
     * @returns 4 Categories with no subcategories or recipies, catgories A,B, C and category "no category".
     */
    public async getTestRecipeCategoryEntities(
        _testContext: DatabaseTestContext,
    ): Promise<RecipeCategory[]> {
        const businessId = await this.getDefaultBusinessId();
        return [CONSTANT.REC_CAT_A, CONSTANT.REC_CAT_B, CONSTANT.REC_CAT_C].map(
            (name) => this.categoryRepo.create({ name, businessId }),
        );
    }

    /**
     * Dependencies: RecipeCategory
     * @returns returns 6 sub-categories(Sub cat 1-4, for categories a,b and "no sub-category" for each)
     */
    public async getTestRecipeSubCategoryEntities(
        testContext: DatabaseTestContext,
    ): Promise<RecipeSubCategory[]> {
        await this.initRecipeCategoryTestingDatabase(testContext);

        const businessId = await this.getDefaultBusinessId();
        const specs: [name: string, parentName: string][] = [
            [CONSTANT.REC_SUBCAT_1, CONSTANT.REC_CAT_A],
            [CONSTANT.REC_SUBCAT_2, CONSTANT.REC_CAT_A],
            [CONSTANT.REC_SUBCAT_3, CONSTANT.REC_CAT_B],
            [CONSTANT.REC_SUBCAT_4, CONSTANT.REC_CAT_B],
        ];

        const subCategories: RecipeSubCategory[] = [];
        for (const [name, parentName] of specs) {
            subCategories.push(
                this.subCategoryRepo.create({
                    name,
                    businessId,
                    parentCategory: await this.categoryByName(
                        parentName,
                        businessId,
                    ),
                }),
            );
        }
        return subCategories;
    }

    /**
     * Dependencies: RecipeCategory, RecipeSubCategory
     * @returns
     */
    public async getTestRecipeEntities(
        testContext: DatabaseTestContext,
    ): Promise<Recipe[]> {
        await this.initRecipeCategoryTestingDatabase(testContext);
        await this.initRecipeSubCategoryTestingDatabase(testContext);
        await this.inventoryItemTestUtil.initInventoryItemTestDatabase(
            testContext,
        );

        const businessId = await this.getDefaultBusinessId();
        const specs: {
            name: string;
            isIngredient: boolean;
            batchResultQuantity: number;
            batchResultUnit: AppUnit;
            servingSizeQuantity: number;
            servingSizeUnit: AppUnit;
            salesPrice: number;
            category: string | null;
            subCategory: string | null;
        }[] = [
            {
                name: CONSTANT.REC_A,
                isIngredient: false,
                batchResultQuantity: 1,
                batchResultUnit: 'lb',
                servingSizeQuantity: 2,
                servingSizeUnit: 'oz',
                salesPrice: 4.99,
                category: CONSTANT.REC_CAT_A,
                subCategory: CONSTANT.REC_SUBCAT_1,
            },
            {
                name: CONSTANT.REC_B,
                isIngredient: true,
                batchResultQuantity: 3,
                batchResultUnit: 'l',
                servingSizeQuantity: 4,
                servingSizeUnit: 'ml',
                salesPrice: 8.99,
                category: CONSTANT.REC_CAT_A,
                subCategory: CONSTANT.REC_SUBCAT_2,
            },
            {
                name: CONSTANT.REC_C,
                isIngredient: false,
                batchResultQuantity: 5,
                batchResultUnit: 'kg',
                servingSizeQuantity: 6,
                servingSizeUnit: 'g',
                salesPrice: 12.99,
                category: CONSTANT.REC_CAT_A,
                subCategory: null,
            },
            {
                name: CONSTANT.REC_D,
                isIngredient: false,
                batchResultQuantity: 1,
                batchResultUnit: 'lb',
                servingSizeQuantity: 2,
                servingSizeUnit: 'oz',
                salesPrice: 4.99,
                category: CONSTANT.REC_CAT_B,
                subCategory: CONSTANT.REC_SUBCAT_3,
            },
            {
                name: CONSTANT.REC_E,
                isIngredient: false,
                batchResultQuantity: 3,
                batchResultUnit: 'l',
                servingSizeQuantity: 4,
                servingSizeUnit: 'ml',
                salesPrice: 8.99,
                category: CONSTANT.REC_CAT_B,
                subCategory: CONSTANT.REC_SUBCAT_4,
            },
            {
                name: CONSTANT.REC_F,
                isIngredient: true,
                batchResultQuantity: 5,
                batchResultUnit: 'kg',
                servingSizeQuantity: 6,
                servingSizeUnit: 'g',
                salesPrice: 12.99,
                category: null,
                subCategory: null,
            },
        ];

        const recipes: Recipe[] = [];
        for (const spec of specs) {
            recipes.push(
                this.recipeRepo.create({
                    name: spec.name,
                    businessId,
                    isIngredient: spec.isIngredient,
                    batchResultQuantity: spec.batchResultQuantity,
                    batchResultUnit: spec.batchResultUnit,
                    servingSizeQuantity: spec.servingSizeQuantity,
                    servingSizeUnit: spec.servingSizeUnit,
                    salesPrice: String(spec.salesPrice),
                    category: spec.category
                        ? await this.categoryByName(spec.category, businessId)
                        : null,
                    subCategory: spec.subCategory
                        ? await this.subCategoryRepo.findOneOrFail({
                              where: { name: spec.subCategory, businessId },
                          })
                        : null,
                }),
            );
        }
        return recipes;
    }

    /**
     * Inserts 12 recipe ingredients into database,
     * - with recipe C referencing recipe B as an ingredient
     * - Depends on InventoryItems and Recipe, which are initialized beforehand.
     */
    public async initRecipeIngredientTestingDatabase(
        testContext: DatabaseTestContext,
    ): Promise<void> {
        if (this.initIngredient) {
            return;
        }
        this.initIngredient = true;

        testContext.addCleanupFunction(() =>
            this.cleanupRecipeIngredientTestingDatabase(),
        );

        const ingredients =
            await this.getTestRecipeIngredientEntities(testContext);
        for (const ingredient of ingredients) {
            const exists = await this.ingredientRepo.findOne({
                where: {
                    ingredientInventoryItem: ingredient.ingredientInventoryItem
                        ? { id: ingredient.ingredientInventoryItem.id }
                        : undefined,
                    ingredientRecipe: ingredient.ingredientRecipe
                        ? { id: ingredient.ingredientRecipe.id }
                        : undefined,
                    parentRecipe: { id: ingredient.parentRecipe.id },
                },
            });
            if (!exists) {
                await this.ingredientRepo.save(ingredient);
            }
        }
    }

    /**
     *  -Inserts 4 categories into database,
     * - categories A,B,C,
     * - and No Category
     *  -No Dependencies
     */
    public async initRecipeCategoryTestingDatabase(
        testContext: DatabaseTestContext,
    ): Promise<void> {
        if (this.initCategory) {
            return;
        }
        this.initCategory = true;

        const categories =
            await this.getTestRecipeCategoryEntities(testContext);
        const toInsert: RecipeCategory[] = [];

        testContext.addCleanupFunction(() =>
            this.cleanupRecipeCategoryTestingDatabase(),
        );

        for (const category of categories) {
            const exists = await this.categoryRepo.findOne({
                where: { name: category.name, businessId: category.businessId },
            });
            if (!exists) {
                toInsert.push(category);
            }
        }
        await this.categoryRepo.insert(toInsert);
    }

    /**
     * Inserts 6 sub categories into the database,
     * - 3 each for category A and B, subCat 1-4 (CatA: subCat 1 and 2 ect.),
     * - and no category for each cat A and B
     * - Dependent on RecipeCategory entitiy and inserts before.
     */
    public async initRecipeSubCategoryTestingDatabase(
        testContext: DatabaseTestContext,
    ): Promise<void> {
        if (this.initSubCategory) {
            return;
        }
        this.initSubCategory = true;

        const subCategories =
            await this.getTestRecipeSubCategoryEntities(testContext);
        const toInsert: RecipeSubCategory[] = [];

        testContext.addCleanupFunction(() =>
            this.cleanupRecipeSubCategoryTestingDatabase(),
        );

        for (const subCat of subCategories) {
            const exists = await this.subCategoryRepo.findOne({
                where: { name: subCat.name, businessId: subCat.businessId },
            });
            if (!exists) {
                toInsert.push(subCat);
            }
        }

        await this.subCategoryRepo.insert(toInsert);
    }

    /**
     * Inserts 6 Recipes (A-F) into the database,
     * - Recipes B is marked an Ingredient Recipe (isIngredient = true),
     * - Depends on RecipeCategory and RecipeSubCategory, which are initialized beforehand
     */
    public async initRecipeTestingDatabase(
        testContext: DatabaseTestContext,
    ): Promise<void> {
        if (this.initRecipe) {
            return;
        }
        this.initRecipe = true;

        const recipes = await this.getTestRecipeEntities(testContext);
        const toInsert: Recipe[] = [];

        testContext.addCleanupFunction(() =>
            this.cleanupRecipeTestingDatabase(),
        );

        for (const recipe of recipes) {
            const exists = await this.recipeRepo.findOne({
                where: { name: recipe.name, businessId: recipe.businessId },
            });
            if (!exists) {
                toInsert.push(recipe);
            }
        }

        await this.recipeRepo.insert(toInsert);
    }

    public async cleanupRecipeIngredientTestingDatabase(): Promise<void> {
        await this.ingredientRepo.deleteAll();
    }

    public async cleanupRecipeCategoryTestingDatabase(): Promise<void> {
        await this.categoryRepo.deleteAll();
    }

    public async cleanupRecipeSubCategoryTestingDatabase(): Promise<void> {
        await this.subCategoryRepo.deleteAll();
    }

    public async cleanupRecipeTestingDatabase(): Promise<void> {
        await this.recipeRepo.deleteAll();
    }

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.

    /**
     * 3 categories: A, B, C. `businessId` defaults to a shared fixture
     * business (see `getDefaultBusinessId`) — pass one explicitly when the
     * test exercises business partitioning.
     */
    public async seedCategories(
        P: string = '',
        businessId?: number,
    ): Promise<{ categories: RecipeCategory[] }> {
        const effectiveBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const names = [
            CONSTANT.REC_CAT_A,
            CONSTANT.REC_CAT_B,
            CONSTANT.REC_CAT_C,
        ];
        const categories: RecipeCategory[] = [];
        for (const name of names) {
            const entityName = P ? `${P}-${name}` : name;
            categories.push(
                await this.categoryRepo.save(
                    this.categoryRepo.create({
                        name: entityName,
                        businessId: effectiveBusinessId,
                    }),
                ),
            );
        }
        return { categories };
    }

    /**
     * categories order: [A, B, C]. subCategories order: [sub1, sub2] under A, [sub3, sub4] under B.
     * Each sub-category takes its parent's business; `businessId` defaults to
     * a shared fixture business — pass one explicitly when the test exercises
     * business partitioning.
     */
    public async seedSubCategories(
        P: string = '',
        businessId?: number,
    ): Promise<{
        categories: RecipeCategory[];
        subCategories: RecipeSubCategory[];
    }> {
        const { categories } = await this.seedCategories(P, businessId);
        const names = [
            CONSTANT.REC_SUBCAT_1,
            CONSTANT.REC_SUBCAT_2,
            CONSTANT.REC_SUBCAT_3,
            CONSTANT.REC_SUBCAT_4,
        ];
        const parents = [
            categories[0],
            categories[0],
            categories[1],
            categories[1],
        ];

        const subCategories: RecipeSubCategory[] = [];
        for (let i = 0; i < names.length; i++) {
            const entityName = P ? `${P}-${names[i]}` : names[i];
            subCategories.push(
                await this.subCategoryRepo.save(
                    this.subCategoryRepo.create({
                        name: entityName,
                        parentCategory: parents[i],
                        businessId: parents[i].businessId,
                    }),
                ),
            );
        }
        return { categories, subCategories };
    }

    /**
     * Delegates to InventoryItemTestingUtil.seedItems for the ingredient
     * dependency chain. `businessId` defaults to this util's fixture business,
     * so seeded items are valid ingredients of recipes seeded with the same
     * default.
     */
    public async seedInventoryItems(
        P: string = '',
        businessId?: number,
    ): Promise<{
        categories: InventoryItemCategory[];
        vendors: InventoryItemVendor[];
        items: InventoryItem[];
    }> {
        return this.inventoryItemTestUtil.seedItems(
            P,
            businessId ?? (await this.getDefaultBusinessId()),
        );
    }

    /**
     * recipes order: [A, B, C, D].
     * - A: category A / sub1, not an ingredient.
     * - B: category A / sub2, isIngredient = true (usable as a sub-recipe ingredient).
     * - C: category B / sub3, not an ingredient.
     * - D: uncategorized, not an ingredient.
     *
     * Recipes and their categories are in `businessId`, which defaults to a
     * shared fixture business — pass one explicitly when the test exercises
     * business partitioning.
     */
    public async seedRecipes(
        P: string = '',
        businessId?: number,
    ): Promise<{
        categories: RecipeCategory[];
        subCategories: RecipeSubCategory[];
        recipes: Recipe[];
    }> {
        const effectiveBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const { categories, subCategories } = await this.seedSubCategories(
            P,
            effectiveBusinessId,
        );

        const specs: {
            name: string;
            category: RecipeCategory | null;
            subCategory: RecipeSubCategory | null;
            isIngredient: boolean;
            batchQty: number;
            batchUnit: AppUnit;
            servingQty: number;
            servingUnit: AppUnit;
            price: number;
        }[] = [
            {
                name: 'recipe-a',
                category: categories[0],
                subCategory: subCategories[0],
                isIngredient: false,
                batchQty: 1,
                batchUnit: 'lb',
                servingQty: 2,
                servingUnit: 'oz',
                price: 4.99,
            },
            {
                name: 'recipe-b',
                category: categories[0],
                subCategory: subCategories[1],
                isIngredient: true,
                batchQty: 3,
                batchUnit: 'l',
                servingQty: 4,
                servingUnit: 'ml',
                price: 8.99,
            },
            {
                name: 'recipe-c',
                category: categories[1],
                subCategory: subCategories[2],
                isIngredient: false,
                batchQty: 5,
                batchUnit: 'kg',
                servingQty: 6,
                servingUnit: 'g',
                price: 12.99,
            },
            {
                name: 'recipe-d',
                category: null,
                subCategory: null,
                isIngredient: false,
                batchQty: 1,
                batchUnit: 'lb',
                servingQty: 2,
                servingUnit: 'oz',
                price: 4.99,
            },
        ];

        const recipes: Recipe[] = [];
        for (const spec of specs) {
            const entityName = P ? `${P}-${spec.name}` : spec.name;
            recipes.push(
                await this.recipeRepo.save(
                    this.recipeRepo.create({
                        name: entityName,
                        businessId: effectiveBusinessId,
                        isIngredient: spec.isIngredient,
                        batchResultQuantity: spec.batchQty,
                        batchResultUnit: spec.batchUnit,
                        servingSizeQuantity: spec.servingQty,
                        servingSizeUnit: spec.servingUnit,
                        salesPrice: String(spec.price),
                        category: spec.category,
                        subCategory: spec.subCategory,
                    }),
                ),
            );
        }

        return { categories, subCategories, recipes };
    }

    /**
     * ingredients order: [recipeA<-invItems[0], recipeA<-recipeB, recipeC<-invItems[3]].
     * recipeB (isIngredient=true) and recipeD have no ingredients of their own.
     * Everything is seeded into `businessId` (default: the fixture business).
     */
    public async seedIngredients(
        P: string = '',
        businessId?: number,
    ): Promise<{
        categories: RecipeCategory[];
        subCategories: RecipeSubCategory[];
        recipes: Recipe[];
        invCategories: InventoryItemCategory[];
        invVendors: InventoryItemVendor[];
        invItems: InventoryItem[];
        ingredients: RecipeIngredient[];
    }> {
        const effectiveBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const { categories, subCategories, recipes } = await this.seedRecipes(
            P,
            effectiveBusinessId,
        );
        const {
            categories: invCategories,
            vendors: invVendors,
            items: invItems,
        } = await this.seedInventoryItems(P, effectiveBusinessId);

        const [recipeA, recipeB, recipeC] = recipes;

        const specs: {
            parent: Recipe;
            item: InventoryItem | null;
            recipe: Recipe | null;
            quantity: number;
            unit: AppUnit;
        }[] = [
            {
                parent: recipeA,
                item: invItems[0],
                recipe: null,
                quantity: 0.5,
                unit: 'oz',
            },
            {
                parent: recipeA,
                item: null,
                recipe: recipeB,
                quantity: 1,
                unit: 'oz',
            },
            {
                parent: recipeC,
                item: invItems[3],
                recipe: null,
                quantity: 2,
                unit: 'lb',
            },
        ];

        const ingredients: RecipeIngredient[] = [];
        for (const spec of specs) {
            ingredients.push(
                await this.ingredientRepo.save(
                    this.ingredientRepo.create({
                        parentRecipe: spec.parent,
                        ingredientInventoryItem: spec.item,
                        ingredientRecipe: spec.recipe,
                        quantity: spec.quantity,
                        unit: spec.unit,
                    }),
                ),
            );
        }

        return {
            categories,
            subCategories,
            recipes,
            invCategories,
            invVendors,
            invItems,
            ingredients,
        };
    }
}
