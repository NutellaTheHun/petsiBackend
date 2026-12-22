import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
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
import { recipeToDto } from '../utils/entity-transformers/recipe.dto.transformer';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';
import { RecipeValidator } from './recipe.valdiator';

const P = `t${Date.now()}`;

describe('recipe validator', () => {
    let testingUtil: RecipeTestUtil;
    let testCtx: DatabaseTestContext;

    let validator: RecipeValidator;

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

    /** A second business, for per-business uniqueness and same-business edges. */
    let otherBusiness: Business;
    let other: Awaited<ReturnType<RecipeTestUtil['seedIngredients']>>;
    let menuItemRepo: Repository<MenuItem>;
    /** A menu item in each business, for the produced-menu-item edge. */
    let menuItem: MenuItem;
    let otherMenuItem: MenuItem;

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule();
        testingUtil = module.get<RecipeTestUtil>(RecipeTestUtil);
        validator = module.get<RecipeValidator>(RecipeValidator);

        recipeRepo = module.get(getRepositoryToken(Recipe));
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        ingredientRepo = module.get(getRepositoryToken(RecipeIngredient));
        invCategoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        invVendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        invItemRepo = module.get(getRepositoryToken(InventoryItem));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        [menuItem, otherMenuItem] = await menuItemRepo.save([
            menuItemRepo.create({
                businessId: business.id,
                name: `${P}-produced-item`,
                type: MENU_ITEM_TYPES.SINGLE,
            }),
            menuItemRepo.create({
                businessId: otherBusiness.id,
                name: `${P}-other-produced-item`,
                type: MENU_ITEM_TYPES.SINGLE,
            }),
        ]);
        ({
            categories,
            subCategories,
            recipes,
            invCategories,
            invVendors,
            invItems,
            ingredients,
        } = await testingUtil.seedIngredients(P, business.id));
        other = await testingUtil.seedIngredients(
            `${P}-other`,
            otherBusiness.id,
        );
    });

    afterAll(async () => {
        await ingredientRepo.delete(
            [...ingredients, ...other.ingredients].map((i) => i.id),
        );
        await recipeRepo.delete(
            [...recipes, ...other.recipes].map((r) => r.id),
        );
        await subCategoryRepo.delete(
            [...subCategories, ...other.subCategories].map((s) => s.id),
        );
        await categoryRepo.delete(
            [...categories, ...other.categories].map((c) => c.id),
        );
        await invItemRepo.delete(
            [...invItems, ...other.invItems].map((i) => i.id),
        );
        await invVendorRepo.delete(
            [...invVendors, ...other.invVendors].map((v) => v.id),
        );
        await invCategoryRepo.delete(
            [...invCategories, ...other.invCategories].map((c) => c.id),
        );
        await menuItemRepo.delete([menuItem.id, otherMenuItem.id]);
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    // Create Validation Tests
    it('successfully validate create: no validation errors', async () => {
        const category = await categoryRepo.findOneOrFail({
            where: { id: categories[0].id },
            relations: ['subCategories'],
        });

        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe`,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            salesPrice: 10.99,
            categoryId: category.id,
            subCategoryId: category.subCategories[0].id,
            isIngredient: true,
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[0].id,
                    quantity: 3,
                    unit: 'oz',
                }),
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[1].id,
                    quantity: 4,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: recipes[0].name,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: false,
            ingredients: [],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate create: requires category if assigning sub-category', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-2`,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            subCategoryId: subCategories[0].id,
            isIngredient: false,
            ingredients: [],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'subCategory',
            ]),
        );
    });

    it('fail validate create: invalid category / subcategory combination', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-3`,
            ingredients: [],
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            categoryId: categories[0].id,
            subCategoryId: subCategories[2].id,
            isIngredient: false,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'subCategory',
            ]),
        );
    });

    it('fail validate create: batchResultUnit and batchResultQuantity must both be populated', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-4`,
            ingredients: [],
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: false,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'batchResultQuantity',
                'batchResultUnit',
            ]),
        );
    });

    it('fail validate create: servingSizeQuantity and servingSizeUnit must both be populated', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-5`,
            ingredients: [],
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            isIngredient: false,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'servingSizeQuantity',
                'servingSizeUnit',
            ]),
        );
    });

    it('fail validate create: serving size quantity cannot be 0', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-6`,
            ingredients: [],
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 0,
            servingSizeUnit: 'oz',
            isIngredient: false,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'servingSizeQuantity',
            ]),
        );
    });

    it('fail validate create: batch result quantity cannot be 0', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-7`,
            ingredients: [],
            batchResultQuantity: 0,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: false,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'batchResultQuantity',
            ]),
        );
    });

    it('fail validate create: sales price cannot be 0', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-8`,
            ingredients: [],
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            salesPrice: -1,
            isIngredient: false,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'salesPrice',
            ]),
        );
    });

    it('fail validate create: duplicate ingredients', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-9`,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: true,
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[0].id,
                    quantity: 3,
                    unit: 'oz',
                }),
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[0].id,
                    quantity: 4,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['ingredients'],
                [0, 1],
            ),
        );
    });

    it('fail validate create: nested ingredients validator errors: missing reference for ingredient', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-10`,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: true,
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    quantity: 3,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'ingredientInventoryItem',
                'ingredientRecipe',
            ]),
        );
    });

    it('fail validate create: nested ingredients validator errors: cannot provide both an inventory item and a recipe as an ingredient', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-11`,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: true,
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[0].id,
                    ingredientRecipeId: recipes[1].id,
                    quantity: 3,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'ingredientInventoryItem',
                'ingredientRecipe',
            ]),
        );
    });

    it('fail validate create: recipeIngredient isIngredient is false', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-12`,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: true,
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientRecipeId: recipes[2].id,
                    quantity: 3,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'ingredientRecipe',
            ]),
        );
    });

    it('fail validate create: nested ingredients validator errors: quantity cannot be 0', async () => {
        const dto: RecipeDto = plainToInstance(RecipeDto, {
            businessId: business.id,
            name: `${P}-new-recipe-13`,
            batchResultQuantity: 5,
            batchResultUnit: 'lb',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: true,
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[0].id,
                    quantity: 0,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update: no validation errors', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'producedMenuItem',
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
                'category',
                'subCategory',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            name: `${P}-updated-recipe-name`,
            batchResultQuantity: 10,
            batchResultUnit: 'g',
            servingSizeQuantity: 2,
            servingSizeUnit: 'oz',
            isIngredient: false,
            salesPrice: 15.99,
            categoryId: categories[0].id,
            subCategoryId: subCategories[0].id,
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[1].id,
                    quantity: 5,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            name: recipes[1].name,
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: requires category if assigning sub-category', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            categoryId: null,
            subCategoryId: subCategories[0].id,
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'subCategory',
            ]),
        );
    });

    it('fail validate update: invalid category / subcategory combination', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            categoryId: categories[0].id,
            subCategoryId: subCategories[2].id,
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'subCategory',
            ]),
        );
    });

    it('fail validate update: batch result quantity cannot be 0', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            batchResultQuantity: 0,
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'batchResultQuantity',
            ]),
        );
    });

    it('fail validate update: sales price cannot be 0', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            salesPrice: -1,
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'salesPrice',
            ]),
        );
    });

    it('fail validate update: duplicate ingredients', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[2].id,
                    quantity: 3,
                    unit: 'oz',
                }),
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[2].id,
                    quantity: 4,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['ingredients'],
                [0, 1],
            ),
        );
    });

    it('fail validate update: nested ingredients validator errors: missing reference for ingredient', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    quantity: 3,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'ingredientInventoryItem',
                'ingredientRecipe',
            ]),
        );
    });

    it('fail validate update: nested ingredients validator errors: cannot provide both an inventory item and a recipe as an ingredient', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[0].id,
                    ingredientRecipeId: recipes[1].id,
                    quantity: 3,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'ingredientInventoryItem',
                'ingredientRecipe',
            ]),
        );
    });

    it('fail validate update: nested ingredients validator errors: quantity cannot be 0', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientInventoryItemId: invItems[1].id,
                    quantity: 0,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    it('fail validate update: recipeIngredient isIngredient is false', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[0].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientRecipeId: recipes[2].id,
                    quantity: 3,
                    unit: 'oz',
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'ingredientRecipe',
            ]),
        );
    });

    it('fail validate update: nested ingredients validator errors: recipe cannot add itself as an ingredient', async () => {
        const recipeToUpdate = await recipeRepo.findOneOrFail({
            where: { id: recipes[1].id },
            relations: [
                'ingredients',
                'ingredients.ingredientInventoryItem',
                'ingredients.ingredientRecipe',
            ],
        });

        const dto = recipeToDto(recipeToUpdate, {
            ingredients: [
                plainToInstance(RecipeIngredientRowDto, {
                    ingredientRecipeId: recipeToUpdate.id,
                    quantity: 3,
                    unit: 'oz',
                }),
            ],
            isIngredient: true,
        });

        const errors = await validator.validateDto(
            dto,
            recipeToUpdate.id,
            recipeToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'ingredients', index: 0 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'ingredientRecipe',
            ]),
        );
    });

    describe('ingredient rows (full set, keyed by index)', () => {
        const loadRecipe = (id: number) =>
            recipeRepo.findOneOrFail({
                where: { id },
                relations: [
                    'producedMenuItem',
                    'category',
                    'subCategory',
                    'ingredients',
                    'ingredients.ingredientInventoryItem',
                    'ingredients.ingredientRecipe',
                ],
            });

        const newRow = (fields: Record<string, unknown>) =>
            plainToInstance(RecipeIngredientRowDto, {
                quantity: 1,
                unit: 'oz',
                ...fields,
            });

        it('successfully validate update: echoed, changed and new rows', async () => {
            const recipeToUpdate = await loadRecipe(recipes[0].id);
            const echoed = recipeToDto(recipeToUpdate).ingredients ?? [];
            expect(echoed.length).toBeGreaterThan(1);
            const dto = recipeToDto(recipeToUpdate, {
                ingredients: [
                    { ...echoed[0], quantity: 9 },
                    ...echoed.slice(1),
                    newRow({ ingredientInventoryItemId: invItems[4].id }),
                ],
            });
            expect(
                await validator.validateDto(
                    dto,
                    recipeToUpdate.id,
                    recipeToUpdate,
                ),
            ).toBeNull();
        });

        it('fail validate create: a row id is INCONSISTENT_STATE at its index', async () => {
            const dto = plainToInstance(RecipeDto, {
                businessId: business.id,
                name: `${P}-row-id-on-create`,
                isIngredient: false,
                ingredients: [
                    newRow({ ingredientInventoryItemId: invItems[0].id }),
                    newRow({
                        id: ingredients[0].id,
                        ingredientInventoryItemId: invItems[1].id,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'ingredients', index: 1 }],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'id',
                ]),
            );
        });

        it("fail validate update: another recipe's ingredient id is INVALID_REFERENCE at its index", async () => {
            const recipeToUpdate = await loadRecipe(recipes[0].id);
            const echoed = recipeToDto(recipeToUpdate).ingredients ?? [];
            // ingredients[2] belongs to recipe C
            const foreign = newRow({
                id: ingredients[2].id,
                ingredientInventoryItemId: invItems[5].id,
            });
            const dto = recipeToDto(recipeToUpdate, {
                ingredients: [...echoed, foreign],
            });
            const errors = await validator.validateDto(
                dto,
                recipeToUpdate.id,
                recipeToUpdate,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'ingredients', index: echoed.length }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
        });

        it('fail validate update: value errors on existing and new rows at their indexes', async () => {
            const recipeToUpdate = await loadRecipe(recipes[0].id);
            const [first, second] =
                recipeToDto(recipeToUpdate).ingredients ?? [];
            const dto = recipeToDto(recipeToUpdate, {
                ingredients: [
                    first,
                    { ...second, quantity: 0 },
                    newRow({ ingredientRecipeId: recipes[2].id }),
                ],
            });
            const errors = await validator.validateDto(
                dto,
                recipeToUpdate.id,
                recipeToUpdate,
            );
            expectValidationErrorSize(errors, 2);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'ingredients', index: 1 }],
                createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                    'quantity',
                ]),
            );
            // recipe C isn't marked isIngredient
            expectValidationErrorPayload(
                errors,
                [{ prop: 'ingredients', index: 2 }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'ingredientRecipe',
                ]),
            );
        });

        it('fail validate update: duplicates among echoed and new rows report their indexes', async () => {
            const recipeToUpdate = await loadRecipe(recipes[0].id);
            const echoed = recipeToDto(recipeToUpdate).ingredients ?? [];
            const itemRow = echoed.findIndex(
                (r) => r.ingredientInventoryItemId != null,
            );
            expect(itemRow).toBeGreaterThanOrEqual(0);
            const dto = recipeToDto(recipeToUpdate, {
                ingredients: [
                    ...echoed,
                    newRow({
                        ingredientInventoryItemId:
                            echoed[itemRow].ingredientInventoryItemId,
                    }),
                ],
            });
            const errors = await validator.validateDto(
                dto,
                recipeToUpdate.id,
                recipeToUpdate,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload(
                    'DUPLICATE_ITEMS',
                    undefined,
                    ['ingredients'],
                    [itemRow, echoed.length],
                ),
            );
        });

        it('successfully validate update: `ingredients: []`', async () => {
            const recipeToUpdate = await loadRecipe(recipes[0].id);
            expect(
                await validator.validateDto(
                    recipeToDto(recipeToUpdate, { ingredients: [] }),
                    recipeToUpdate.id,
                    recipeToUpdate,
                ),
            ).toBeNull();
        });
    });

    describe('business partitioning', () => {
        const createDto = (overrides: Record<string, unknown>) =>
            plainToInstance(RecipeDto, {
                businessId: business.id,
                name: `${P}-partition-recipe`,
                isIngredient: false,
                ingredients: [],
                ...overrides,
            });

        it('successfully validate create: same name in another business', async () => {
            const dto = createDto({
                businessId: otherBusiness.id,
                name: recipes[0].name,
            });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });

        it('fail validate create: businessId missing', async () => {
            const dto = createDto({ businessId: undefined });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                    'businessId',
                ]),
            );
        });

        const loadStored = (id: number) =>
            recipeRepo.findOneOrFail({
                where: { id },
                relations: [
                    'producedMenuItem',
                    'category',
                    'subCategory',
                    'ingredients',
                    'ingredients.ingredientInventoryItem',
                    'ingredients.ingredientRecipe',
                ],
            });

        it('successfully validate update: an echo passes', async () => {
            const stored = await loadStored(recipes[0].id);
            const errors = await validator.validateDto(
                recipeToDto(stored),
                stored.id,
                stored,
            );
            expect(errors).toBeNull();
        });

        it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
            const stored = await loadStored(recipes[0].id);
            const dto = recipeToDto(stored, { businessId: otherBusiness.id });
            const errors = await validator.validateDto(dto, stored.id, stored);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'businessId',
                ]),
            );
        });

        it('fail validate create: category from another business', async () => {
            const dto = createDto({ categoryId: other.categories[0].id });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'category',
                ]),
            );
        });

        it('fail validate create: sub-category from another business', async () => {
            // The foreign sub-category is also not under the recipe's own
            // category, but enforceValidSize skips a sub-category that
            // already failed.
            const dto = createDto({
                categoryId: categories[0].id,
                subCategoryId: other.subCategories[0].id,
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'subCategory',
                ]),
            );
        });

        it("fail validate create: ingredient's inventory item from another business", async () => {
            const dto = createDto({
                ingredients: [
                    plainToInstance(RecipeIngredientRowDto, {
                        ingredientInventoryItemId: other.invItems[0].id,
                        quantity: 1,
                        unit: 'oz',
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'ingredients', index: 0 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'ingredientInventoryItem',
                ]),
            );
        });

        it("fail validate create: ingredient's sub-recipe from another business", async () => {
            // other.recipes[1] has isIngredient = true, so the only error is
            // the business mismatch.
            const dto = createDto({
                ingredients: [
                    plainToInstance(RecipeIngredientRowDto, {
                        ingredientRecipeId: other.recipes[1].id,
                        quantity: 1,
                        unit: 'oz',
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'ingredients', index: 0 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'ingredientRecipe',
                ]),
            );
        });

        it('successfully validate create: produced menu item in the same business', async () => {
            const dto = createDto({ producedMenuItemId: menuItem.id });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });

        it('fail validate create: produced menu item from another business', async () => {
            const dto = createDto({ producedMenuItemId: otherMenuItem.id });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'producedMenuItem',
                ]),
            );
        });
    });
});
