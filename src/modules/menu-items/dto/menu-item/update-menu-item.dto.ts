import { ApiProperty } from '@nestjs/swagger';
import {
    IsArray,
    IsIn,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { MENU_ITEM_TYPES } from '../../utils/menu-item-type';

import { Type } from 'class-transformer';
import { EntityId } from '../../../../common/types';
import { MenuItemCategory } from '../../entities/menu-item-category.entity';
import { MenuItemSize } from '../../entities/menu-item-size.entity';
import {
    CONTAINER_MENU_ITEMS_DESCRIPTION,
    MenuItemContainerItemRowDto,
} from '../menu-item-container-item/menu-item-container-item-row.dto';
import { DynamicPropertyValueDto } from './dynamic-property-value.dto';

export class UpdateMenuItemDto {
    @ApiProperty({
        description: 'Name of MenuItem entity.',
        example: 'box of 6 muffins',
        type: 'string',
    })
    @IsString()
    @IsNotEmpty()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        enum: Object.values(MENU_ITEM_TYPES),
        description: 'Either single or container',
        example: 'single',
        type: 'string',
    })
    @IsNotEmpty()
    @IsString()
    @IsIn(Object.values(MENU_ITEM_TYPES))
    readonly type: string;

    @ApiProperty({
        description:
            'Id of MenuItemCategory entity. Pass a null value to remove category',
        example: 1,
        type: 'number',
        nullable: true,
    })
    @IsNotEmpty()
    @IsNumber()
    @IsPositive()
    readonly categoryId: EntityId<MenuItemCategory> | null;

    @ApiProperty({
        description:
            'When present, replaces all sizes for this menu item. Omit to leave sizes unchanged.',
        example: [5, 6],
        type: () => [Number],
        required: false,
    })
    @IsOptional()
    @IsArray()
    @IsNumber({}, { each: true })
    @IsPositive({ each: true })
    readonly sizeIds?: EntityId<MenuItemSize>[];

    @ApiProperty({
        description: CONTAINER_MENU_ITEMS_DESCRIPTION,
        type: () => [MenuItemContainerItemRowDto],
        required: false,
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
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => MenuItemContainerItemRowDto)
    readonly containerMenuItems?: MenuItemContainerItemRowDto[];

    @ApiProperty({
        description:
            'Total size limit of item, when item is of type fixed_container or variable_container',
        type: 'number',
        example: 6,
        nullable: true,
        required: false,
    })
    @IsOptional()
    @IsNumber()
    readonly variableMaxAmount?: number | null;

    @ApiProperty({
        description:
            'Dynamic property values to upsert or clear. Omit a configId to leave that value unchanged.',
        type: () => [DynamicPropertyValueDto],
        required: false,
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => DynamicPropertyValueDto)
    readonly dynamicProperties?: DynamicPropertyValueDto[];
}
