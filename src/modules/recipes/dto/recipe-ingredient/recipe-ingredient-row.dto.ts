import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsIn,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { AppUnit, UNITS } from '../../../../common/units';
import { InventoryItem } from '../../../inventory-items/entities/inventory-item.entity';
import { RecipeIngredient } from '../../entities/recipe-ingredient.entity';
import { Recipe } from '../../entities/recipe.entity';

/**
 * One ingredient of a recipe, as a row of the recipe's `ingredients` array.
 * Without `id` it creates an ingredient; with `id` it updates that existing
 * ingredient of the recipe. The source is exactly one of
 * `ingredientInventoryItemId` or `ingredientRecipeId` (both or neither is
 * `INCONSISTENT_STATE`); `quantity` and `unit` are required on every row.
 */
export class RecipeIngredientRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing ingredient of this recipe, to update it. Omit to create a new ingredient. Not allowed when creating the recipe.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<RecipeIngredient>;

    @ApiPropertyOptional({
        description:
            'Id of the InventoryItem used as the ingredient. Send this or `ingredientRecipeId`, not both.',
        example: 2,
        type: 'number',
        nullable: true,
    })
    @IsOptional()
    @IsNumber()
    @IsPositive()
    readonly ingredientInventoryItemId?: EntityId<InventoryItem> | null;

    @ApiPropertyOptional({
        description:
            'Id of a Recipe (marked `isIngredient`) used as the ingredient. Send this or `ingredientInventoryItemId`, not both.',
        example: 3,
        type: 'number',
        nullable: true,
    })
    @IsOptional()
    @IsNumber()
    @IsPositive()
    readonly ingredientRecipeId?: EntityId<Recipe> | null;

    @ApiProperty({
        description: 'The amount of `unit` the recipe uses.',
        example: 4,
    })
    @IsNumber()
    @IsNotEmpty()
    readonly quantity: number;

    @ApiProperty({
        description:
            'Unit symbol for the ingredient quantity (e.g. "kg", "cup", "ea").',
        example: 'oz',
    })
    @IsIn(Object.values(UNITS))
    @IsNotEmpty()
    readonly unit: AppUnit;
}

export const RECIPE_INGREDIENTS_DESCRIPTION =
    "The full set of the recipe's ingredients. A row without `id` creates an ingredient; a row with `id` updates that ingredient of this recipe (every field is required either way). Existing ingredients missing from the array are deleted, `[]` deletes all of them, and omitting `ingredients` (update) leaves them unchanged.";
