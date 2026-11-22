import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { RecipeSubCategory } from '../../entities/recipe-sub-category.entity';

/**
 * One sub-category of a recipe category, as a row of the category's
 * `subCategories` array. Without `id` it creates a sub-category; with `id` it
 * updates that existing sub-category of the category. `name` is required on
 * every row. A sub-category takes its category's business.
 */
export class RecipeSubCategoryRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing sub-category of this category, to update it. Omit to create a new sub-category. Not allowed when creating the category.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<RecipeSubCategory>;

    @ApiProperty({
        description:
            "Name of the sub-category. Unique within the category's sub-categories and different from the category's own name.",
        example: 'Sweet Pie',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;
}

export const RECIPE_SUB_CATEGORIES_DESCRIPTION =
    "The full set of the category's sub-categories. A row without `id` creates a sub-category; a row with `id` updates that sub-category of this category (every field is required either way). Existing sub-categories missing from the array are deleted (their recipes stay, with no sub-category), `[]` deletes all of them, and omitting `subCategories` (update) leaves them unchanged.";
