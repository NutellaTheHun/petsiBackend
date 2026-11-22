import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import {
    RECIPE_SUB_CATEGORIES_DESCRIPTION,
    RecipeSubCategoryRowDto,
} from '../recipe-sub-category/recipe-sub-category-row.dto';

export class CreateRecipeCategoryDto {
    @ApiProperty({
        description:
            'Id of the Business the category belongs to. Set once on create; it never changes business. Its sub-categories take the same business.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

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
        example: [{ name: 'savory pies' }, { name: 'sweet pies' }],
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => RecipeSubCategoryRowDto)
    readonly subCategories?: RecipeSubCategoryRowDto[];
}
