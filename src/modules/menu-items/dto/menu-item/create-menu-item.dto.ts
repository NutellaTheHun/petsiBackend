import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { MENU_ITEM_TYPES } from '../../utils/menu-item-type';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import { MenuItemCategory } from '../../entities/menu-item-category.entity';
import { MenuItemSize } from '../../entities/menu-item-size.entity';
import {
    CONTAINER_MENU_ITEMS_DESCRIPTION,
    MenuItemContainerItemRowDto,
} from '../menu-item-container-item/menu-item-container-item-row.dto';
import { DynamicPropertyValueDto } from './dynamic-property-value.dto';

export class CreateMenuItemDto {
    @ApiProperty({
        description:
            'Id of the Business the menu item belongs to. Set once on create; it never changes business.',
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
        description: 'Either single or container',
        example: 'single',
        nullable: true,
        type: 'string',
    })
    @IsNotEmpty()
    @IsString()
    @IsIn(Object.values(MENU_ITEM_TYPES))
    readonly type: string;

    @ApiProperty({
        description: 'Id of MenuItemCategory entity.',
        example: 1,
        type: 'number',
        nullable: true,
    })
    @IsOptional()
    @IsNumber()
    @IsPositive()
    readonly categoryId?: EntityId<MenuItemCategory> | null;

    @ApiProperty({
        description:
            'Ids of MenuItemSize entities. Represents the sizes available for the referencing MenuItem.',
        example: [5, 6],
        type: () => Number,
        isArray: true,
    })
    @IsArray()
    @IsNumber({}, { each: true })
    @IsPositive({ each: true })
    @IsNotEmpty()
    readonly sizeIds: EntityId<MenuItemSize>[];

    @ApiProperty({
        description: CONTAINER_MENU_ITEMS_DESCRIPTION,
        type: () => [MenuItemContainerItemRowDto],
        required: false,
        example: [
            {
                parentItemSizeId: 6,
                containedMenuItemId: 2,
                containedItemSizeId: 3,
                quantity: 4,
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
        example: 7,
        nullable: true,
        required: false,
    })
    @IsOptional()
    @IsNumber()
    readonly variableMaxAmount?: number | null;

    @ApiProperty({
        description: 'Dynamic property values to persist with this menu item',
        type: () => [DynamicPropertyValueDto],
        required: false,
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => DynamicPropertyValueDto)
    readonly dynamicProperties?: DynamicPropertyValueDto[];
}
