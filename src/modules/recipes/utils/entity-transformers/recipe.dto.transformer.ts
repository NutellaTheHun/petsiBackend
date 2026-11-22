import { plainToInstance } from 'class-transformer';
import { UpdateRecipeDto } from '../../dto/recipe/update-recipe-dto';
import { Recipe } from '../../entities/recipe.entity';
import { recipeIngredientToRowDto } from './recipe-ingredient.dto.transformer';

/**
 * An update DTO echoing the recipe, with every current ingredient as a row
 * (`ingredients`, `ingredients.ingredientInventoryItem` and
 * `ingredients.ingredientRecipe` must be loaded). `merge` replaces fields,
 * `ingredients` included.
 */
export function recipeToUpdateDto(
    recipe: Recipe,
    merge: Partial<UpdateRecipeDto> = {},
): UpdateRecipeDto {
    return plainToInstance(UpdateRecipeDto, {
        name: recipe.name,
        producedMenuItemId: recipe.producedMenuItem?.id ?? null,
        batchResultQuantity: recipe.batchResultQuantity ?? null,
        batchResultUnit: recipe.batchResultUnit ?? null,
        servingSizeQuantity: recipe.servingSizeQuantity ?? null,
        servingSizeUnit: recipe.servingSizeUnit ?? null,
        salesPrice:
            recipe.salesPrice != null ? Number(recipe.salesPrice) : null,
        isIngredient: recipe.isIngredient,
        categoryId: recipe.category?.id ?? null,
        subCategoryId: recipe.subCategory?.id ?? null,
        ingredients: (recipe.ingredients ?? []).map((ingredient) =>
            recipeIngredientToRowDto(ingredient),
        ),
        ...merge,
    });
}
