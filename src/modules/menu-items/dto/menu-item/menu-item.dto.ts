import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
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
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import { MenuItemCategory } from '../../entities/menu-item-category.entity';
import { MenuItemSize } from '../../entities/menu-item-size.entity';
import { MENU_ITEM_TYPES } from '../../utils/menu-item-type';
import {
    CONTAINER_MENU_ITEMS_DESCRIPTION,
    MenuItemContainerItemRowDto,
} from '../menu-item-container-item/menu-item-container-item-row.dto';
import {
    DYNAMIC_PROPERTIES_DESCRIPTION,
    DynamicPropertyValueDto,
} from './dynamic-property-value.dto';

/**
 * The full menu item, for both `POST` and `PUT`. Every field is required
 * (nullable ones too: `null` clears them), and `sizeIds`,
 * `containerMenuItems` and `dynamicProperties` are each the full set.
 * `version` is required on `PUT` and ignored on `POST`.
 */
export class MenuItemDto {
    @ApiProperty({
        description:
            'Id of the Business the menu item belongs to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`).',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of MenuItem entity.',
        example: 'classic apple',
        type: 'string',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        enum: Object.values(MENU_ITEM_TYPES),
        description:
            'Either single or container. Turning a container single deletes its lines (send `containerMenuItems: []`) and clears `variableMaxAmount`.',
        example: 'single',
        type: 'string',
    })
    @IsNotEmpty()
    @IsString()
    @IsIn(Object.values(MENU_ITEM_TYPES))
    readonly type: string;

    @ApiProperty({
        description:
            'Id of MenuItemCategory entity. Required; `null` for none.',
        example: 1,
        type: 'number',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    @IsPositive()
    readonly categoryId: EntityId<MenuItemCategory> | null;

    @ApiProperty({
        description:
            'Ids of MenuItemSize entities: the full set of sizes the menu item is available in.',
        example: [5, 6],
        type: () => Number,
        isArray: true,
    })
    @IsDefined()
    @IsArray()
    @IsNumber({}, { each: true })
    @IsPositive({ each: true })
    readonly sizeIds: EntityId<MenuItemSize>[];

    @ApiProperty({
        description: `${CONTAINER_MENU_ITEMS_DESCRIPTION} On create, rows have no \`id\`.`,
        type: () => [MenuItemContainerItemRowDto],
        example: [
            {
                id: 1,
                parentItemSizeId: 6,
                containedMenuItemId: 2,
                containedItemSizeId: 3,
                quantity: 4,
            },
            {
                parentItemSizeId: 6,
                containedMenuItemId: 7,
                containedItemSizeId: 3,
                quantity: 2,
            },
        ],
    })
    @IsDefined()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => MenuItemContainerItemRowDto)
    readonly containerMenuItems: MenuItemContainerItemRowDto[];

    @ApiProperty({
        description:
            'Every line quantity of a variable-max container. Required; `null` for a fixed container or a single.',
        type: 'number',
        example: 6,
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    readonly variableMaxAmount: number | null;

    @ApiProperty({
        description: DYNAMIC_PROPERTIES_DESCRIPTION,
        type: () => [DynamicPropertyValueDto],
        example: [{ configId: 1, value: '/images/apple.jpg' }],
    })
    @IsDefined()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => DynamicPropertyValueDto)
    readonly dynamicProperties: DynamicPropertyValueDto[];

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
