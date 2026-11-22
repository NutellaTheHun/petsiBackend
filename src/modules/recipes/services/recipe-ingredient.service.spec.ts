import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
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
import { RecipeIngredientService } from './recipe-ingredient.service';

const P = `t${Date.now()}`;

/** Read-only: ingredients are written through the recipe (see recipe.service.spec). */
describe('recipe ingredient service', () => {
    let ingredientService: RecipeIngredientService;
    let testingUtil: RecipeTestUtil;
    let testCtx: DatabaseTestContext;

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
        const module: TestingModule = await getRecipeTestingModule({});

        testingUtil = module.get<RecipeTestUtil>(RecipeTestUtil);
        ingredientService = module.get<RecipeIngredientService>(
            RecipeIngredientService,
        );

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

    it('should find seeded ingredients in findAll filtered by parentRecipe', async () => {
        const result = await ingredientService.findAll({
            filters: [`parentRecipe=${recipes[0].id}`],
            limit: 100,
        });
        const foundIds = result.items.map((i) => i.id);
        expect(foundIds).toEqual(
            expect.arrayContaining([ingredients[0].id, ingredients[1].id]),
        );
    });

    it('should find one recipe ingredient', async () => {
        const result = await ingredientService.findOne(ingredients[0].id);
        expect(result.id).toEqual(ingredients[0].id);
        expect(typeof result.unit).toEqual('string');
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(ingredientService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
