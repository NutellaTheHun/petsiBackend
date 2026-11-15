import { ApiProperty } from '@nestjs/swagger';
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
import { NestedCreateRecipeSubCategoryDto } from '../recipe-sub-category/nested-create-recipe-sub-category.dto';

export class CreateRecipeCategoryDto {
    @ApiProperty({
        description:
            'Id of the Business the category belongs to. Set once on create; it never changes business. Nested sub-categories take the same business.',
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

    @ApiProperty({
        description:
            'Array of CreateChildRecipeSubCategoryDtos, child dtos are used when creating the parent RecipeCategory with child RecipeSubCategory entities.',
        type: [NestedCreateRecipeSubCategoryDto],
        example: [
            {
                createId: 'c1',
                name: 'savory pies',
            },
            {
                createId: 'c2',
                name: 'sweet pies',
            },
        ],
        required: false,
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => NestedCreateRecipeSubCategoryDto)
    readonly subCategories?: NestedCreateRecipeSubCategoryDto[];
}
