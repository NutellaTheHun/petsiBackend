import { plainToInstance } from 'class-transformer';
import { RecipeDto } from '../../dto/recipe/recipe.dto';
import { Recipe } from '../../entities/recipe.entity';
import { recipeIngredientToRowDto } from './recipe-ingredient.dto.transformer';

/**
 * The full DTO echoing the recipe, `version` included, with every current
 * ingredient as a row (`producedMenuItem`, `category`, `subCategory`,
 * `ingredients`, `ingredients.ingredientInventoryItem` and
 * `ingredients.ingredientRecipe` must be loaded). `merge` replaces fields,
 * `ingredients` included. Internal callers and specs build full requests
 * through this.
 */
export function recipeToDto(
    recipe: Recipe,
    merge: Partial<RecipeDto> = {},
): RecipeDto {
    return plainToInstance(RecipeDto, {
        businessId: recipe.businessId,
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
        ingredients: recipe.ingredients.map((ingredient) =>
            recipeIngredientToRowDto(ingredient),
        ),
        version: recipe.version,
        ...merge,
    });
}
