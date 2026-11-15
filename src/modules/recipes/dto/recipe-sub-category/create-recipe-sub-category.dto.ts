import { ApiProperty } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsPositive,
    IsString,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import { RecipeCategory } from '../../entities/recipe-category.entity';

export class CreateRecipeSubCategoryDto {
    @ApiProperty({
        description:
            "Id of the Business the sub-category belongs to; must be the parent category's business. Set once on create; it never changes business.",
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of the RecipeSubCategory entity.',
        example: 'Sweet Pie',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        description: 'Id of the RecipeCategory parent entity.',
        example: 1,
    })
    @IsNumber()
    @IsNotEmpty()
    @IsPositive()
    readonly parentCategoryId: EntityId<RecipeCategory>;
}
