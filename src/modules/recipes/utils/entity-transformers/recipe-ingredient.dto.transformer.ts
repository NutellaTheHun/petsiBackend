import { plainToInstance } from 'class-transformer';
import { RecipeIngredientRowDto } from '../../dto/recipe-ingredient/recipe-ingredient-row.dto';
import { RecipeIngredient } from '../../entities/recipe-ingredient.entity';

/**
 * A row echoing an existing ingredient (`ingredientInventoryItem` and
 * `ingredientRecipe` must be loaded). `merge` replaces fields.
 */
export function recipeIngredientToRowDto(
    recipeIngredient: RecipeIngredient,
    merge: Partial<RecipeIngredientRowDto> = {},
): RecipeIngredientRowDto {
    return plainToInstance(RecipeIngredientRowDto, {
        id: recipeIngredient.id,
        ingredientInventoryItemId:
            recipeIngredient.ingredientInventoryItem?.id ?? null,
        ingredientRecipeId: recipeIngredient.ingredientRecipe?.id ?? null,
        quantity: Number(recipeIngredient.quantity),
        unit: recipeIngredient.unit,
        ...merge,
    });
}
