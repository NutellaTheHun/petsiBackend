import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsNotEmpty,
    IsOptional,
    IsString,
    ValidateNested,
} from 'class-validator';
import {
    RECIPE_SUB_CATEGORIES_DESCRIPTION,
    RecipeSubCategoryRowDto,
} from '../recipe-sub-category/recipe-sub-category-row.dto';

export class UpdateRecipeCategoryDto {
    @ApiProperty({
        description: 'Name of the RecipeCategory entity.',
        example: 'Pies',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiPropertyOptional({
        description: RECIPE_SUB_CATEGORIES_DESCRIPTION,
        type: [RecipeSubCategoryRowDto],
        example: [{ id: 1, name: 'savory pies' }, { name: 'sweet pies' }],
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => RecipeSubCategoryRowDto)
    readonly subCategories?: RecipeSubCategoryRowDto[];
}
