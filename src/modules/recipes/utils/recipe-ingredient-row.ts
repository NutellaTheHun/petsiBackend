import { EntityManager, Repository } from 'typeorm';
import { ValidatorIdentityBaseInterface } from '../../../common/base/validator-identity.base.interface';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { RecipeIngredientRowDto } from '../dto/recipe-ingredient/recipe-ingredient-row.dto';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { Recipe } from '../entities/recipe.entity';

/**
 * Builds a new ingredient of `recipe` from a full row, without saving it. It
 * is persisted through the recipe's `ingredients` cascade.
 */
export function buildRecipeIngredient(
    manager: EntityManager,
    recipe: Recipe,
    row: RecipeIngredientRowDto,
): RecipeIngredient {
    const ingredient = manager.create(RecipeIngredient, {
        parentRecipe: { id: recipe.id },
    });
    applyRecipeIngredientFields(manager, ingredient, row);
    return ingredient;
}

/** Applies a full row to an existing ingredient, without saving it. */
export function applyRecipeIngredientFields(
    manager: EntityManager,
    ingredient: RecipeIngredient,
    row: RecipeIngredientRowDto,
): void {
    ingredient.ingredientInventoryItem =
        row.ingredientInventoryItemId != null
            ? manager.create(InventoryItem, {
                  id: row.ingredientInventoryItemId,
              })
            : null;
    ingredient.ingredientRecipe =
        row.ingredientRecipeId != null
            ? manager.create(Recipe, { id: row.ingredientRecipeId })
            : null;
    ingredient.quantity = row.quantity;
    ingredient.unit = row.unit;
}

const helper = new ValidatorHelper<
    RecipeIngredient,
    ValidatorIdentityBaseInterface
>();

export interface ValidateRecipeIngredientRowArgs {
    /** The parent's array field holding the row (`ingredients`). */
    field: string;
    /** The row's position in the incoming array, as received. */
    index: number;
    row: RecipeIngredientRowDto;
    /** The current ingredient the row updates, if any (its id goes in the logged path). */
    current?: { id: number };
    /**
     * The recipe's business, which the inventory item or sub-recipe must be
     * in. With none known only existence is checked.
     */
    businessId?: number | null;
    /** The recipe's own id on update: a recipe can't be its own ingredient. */
    recipeId?: number;
    inventoryItemRepo: Repository<InventoryItem>;
    recipeRepo: Repository<Recipe>;
    /** The parent's error map; failures are added as the row's child entry. */
    errorMap: ValidationErrorMap;
}

/**
 * Validates one ingredient row's own fields and reports failures on the
 * row's index under `field`:
 * - exactly one of `ingredientInventoryItemId`/`ingredientRecipeId`
 *   (`INCONSISTENT_STATE`);
 * - the source is in the recipe's business (`REFERENCE_NOT_FOUND`, like a
 *   missing one);
 * - a sub-recipe is marked `isIngredient` and isn't the recipe itself
 *   (`INVALID_REFERENCE` / `INCONSISTENT_STATE`);
 * - `quantity` is positive (`OUT_OF_RANGE`).
 *
 * Ownership of a row `id` and in-array duplicates are the parent's checks.
 */
export async function validateRecipeIngredientRow(
    args: ValidateRecipeIngredientRowArgs,
): Promise<void> {
    const { row } = args;
    const errors = ValidationErrorMap.forRow(args.index, args.current?.id);

    const itemId = row.ingredientInventoryItemId ?? undefined;
    const subRecipeId = row.ingredientRecipeId ?? undefined;
    if ((itemId === undefined) === (subRecipeId === undefined)) {
        errors.addError('INCONSISTENT_STATE', undefined, [
            'ingredientInventoryItem',
            'ingredientRecipe',
        ]);
    }

    if (args.businessId != null) {
        await helper.enforceSameBusiness(
            args.businessId,
            [
                {
                    field: 'ingredientInventoryItem',
                    repo: args.inventoryItemRepo,
                    id: itemId,
                },
                {
                    field: 'ingredientRecipe',
                    repo: args.recipeRepo,
                    id: subRecipeId,
                },
            ],
            errors,
        );
    } else {
        if (itemId !== undefined) {
            await helper.enforceExists(
                itemId,
                args.inventoryItemRepo,
                'ingredientInventoryItem',
                errors,
            );
        }
        if (subRecipeId !== undefined) {
            await helper.enforceExists(
                subRecipeId,
                args.recipeRepo,
                'ingredientRecipe',
                errors,
            );
        }
    }

    if (subRecipeId !== undefined) {
        if (args.recipeId !== undefined && subRecipeId === args.recipeId) {
            errors.addError('INCONSISTENT_STATE', undefined, [
                'ingredientRecipe',
            ]);
        } else {
            const subRecipe = await args.recipeRepo.findOne({
                where: { id: subRecipeId },
                select: { id: true, businessId: true, isIngredient: true },
                loadEagerRelations: false,
            });
            // A sub-recipe from another business is already reported above.
            if (
                subRecipe &&
                (args.businessId == null ||
                    subRecipe.businessId === args.businessId) &&
                !subRecipe.isIngredient
            ) {
                errors.addError(
                    'INVALID_REFERENCE',
                    undefined,
                    ['ingredientRecipe'],
                    { value: subRecipeId },
                );
            }
        }
    }

    helper.enforcePositive(row.quantity, 'quantity', errors);

    if (!errors.isEmpty()) {
        args.errorMap.addChild(args.field, errors);
    }
}

/** The key two ingredient rows collide on: the same inventory item or sub-recipe. */
export function recipeIngredientKey(
    row: RecipeIngredientRowDto,
): string | undefined {
    if (row.ingredientInventoryItemId != null) {
        return `item:${row.ingredientInventoryItemId}`;
    }
    if (row.ingredientRecipeId != null) {
        return `recipe:${row.ingredientRecipeId}`;
    }
    return undefined;
}
