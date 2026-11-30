import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsDefined,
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

/**
 * The full recipe category, for both `POST` and `PUT`. Every field is
 * required, and `subCategories` is the full set. `version` is required on
 * `PUT` and ignored on `POST`.
 */
export class RecipeCategoryDto {
    @ApiProperty({
        description:
            'Id of the Business the category belongs to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`). Its sub-categories take the same business.',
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
        description: `${RECIPE_SUB_CATEGORIES_DESCRIPTION} On create, rows have no \`id\`.`,
        type: [RecipeSubCategoryRowDto],
        example: [{ id: 1, name: 'savory pies' }, { name: 'sweet pies' }],
    })
    @IsDefined()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => RecipeSubCategoryRowDto)
    readonly subCategories: RecipeSubCategoryRowDto[];

    @ApiPropertyOptional({
        description:
            'The version last read. Required on update (a stale value is 409 `VERSION_CONFLICT`); ignored on create.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly version?: number;
}
