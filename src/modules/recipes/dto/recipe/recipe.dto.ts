import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsBoolean,
    IsDefined,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { RequiredNullable } from '../../../../common/decorators/RequiredNullable';
import { AppUnit, UNITS } from '../../../../common/units';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import { MenuItem } from '../../../menu-items/entities/menu-item.entity';
import { RecipeCategory } from '../../entities/recipe-category.entity';
import { RecipeSubCategory } from '../../entities/recipe-sub-category.entity';
import {
    RECIPE_INGREDIENTS_DESCRIPTION,
    RecipeIngredientRowDto,
} from '../recipe-ingredient/recipe-ingredient-row.dto';

/**
 * The full recipe, for both `POST` and `PUT`. Every field is required
 * (nullable ones too: `null` clears them), and `ingredients` is the full set.
 * `version` is required on `PUT` and ignored on `POST`.
 */
export class RecipeDto {
    @ApiProperty({
        description:
            'Id of the Business the recipe belongs to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`).',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of the Recipe entity.',
        example: 'Blueberry Pie',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        description:
            'Id of the MenuItem that the recipe produces. Required; `null` for none.',
        example: 1,
        type: 'number',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    @IsPositive()
    readonly producedMenuItemId: EntityId<MenuItem> | null;

    @ApiProperty({
        description:
            'The unit amount the recipe produces. Required; `null` for none. Sent together with `batchResultUnit`.',
        example: 2,
        type: 'number',
        format: 'decimal',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    readonly batchResultQuantity: number | null;

    @ApiProperty({
        description:
            'Unit symbol expressing the unit size of what the recipe produces. Required; `null` for none.',
        example: 'oz',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsIn(Object.values(UNITS))
    readonly batchResultUnit: AppUnit | null;

    @ApiProperty({
        description:
            'The unit amount of the servingSizeUnit describing the amount that is sold. Required; `null` for none. Sent together with `servingSizeUnit`.',
        example: 4,
        type: 'number',
        format: 'decimal',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    readonly servingSizeQuantity: number | null;

    @ApiProperty({
        description:
            'Unit symbol representing the unit size of what is sold. Required; `null` for none.',
        example: 'oz',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsIn(Object.values(UNITS))
    readonly servingSizeUnit: AppUnit | null;

    @ApiProperty({
        description:
            'The price of purchasing the serving size amount. Required; `null` for none.',
        example: 6,
        type: 'number',
        format: 'decimal',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber({ maxDecimalPlaces: 2 })
    readonly salesPrice: number | null;

    @ApiProperty({
        description:
            'If the recipe is used as an ingredient.(Not sold directly)',
        example: false,
    })
    @IsBoolean()
    readonly isIngredient: boolean;

    @ApiProperty({
        description:
            'Id of the RecipeCategory entity. Required; `null` for none.',
        example: 7,
        type: 'number',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    @IsPositive()
    readonly categoryId: EntityId<RecipeCategory> | null;

    @ApiProperty({
        description:
            'Id of the RecipeSubCategory entity. Must be a sub-category of the referenced RecipeCategory. Required; `null` for none.',
        example: 8,
        type: 'number',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    @IsPositive()
    readonly subCategoryId: EntityId<RecipeSubCategory> | null;

    @ApiProperty({
        description: `${RECIPE_INGREDIENTS_DESCRIPTION} On create, rows have no \`id\`.`,
        type: [RecipeIngredientRowDto],
        example: [
            {
                id: 1,
                ingredientInventoryItemId: 2,
                ingredientRecipeId: null,
                quantity: 3,
                unit: 'oz',
            },
            {
                ingredientInventoryItemId: null,
                ingredientRecipeId: 5,
                quantity: 6,
                unit: 'oz',
            },
        ],
    })
    @IsDefined()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => RecipeIngredientRowDto)
    readonly ingredients: RecipeIngredientRowDto[];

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
