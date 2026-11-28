import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsInt,
    IsNumber,
    IsOptional,
    IsPositive,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { MenuItemSize } from '../../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../../menu-items/entities/menu-item.entity';
import { OrderMenuItem } from '../../entities/order-menu-item.entity';
import {
    CONTAINER_ORDER_MENU_ITEMS_DESCRIPTION,
    OrderContainerItemRowDto,
} from '../order-container-item/order-container-item-row.dto';

/**
 * One item of an order, as a row of the order's `orderedItems` array.
 * Without `id` it creates an order item; with `id` it updates that existing
 * item of the order. Every other field is required on every row. An order
 * item takes its order's location.
 */
export class OrderMenuItemRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing item of this order, to update it. Omit to create a new item. Not allowed when creating the order.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<OrderMenuItem>;

    @ApiProperty({
        description:
            "Id of the MenuItem being ordered, in the order location's business.",
        example: 2,
    })
    @IsInt()
    @IsPositive()
    readonly menuItemId: EntityId<MenuItem>;

    @ApiProperty({
        description:
            'Id of the MenuItemSize. Must be a size of the MenuItem being ordered.',
        example: 3,
    })
    @IsInt()
    @IsPositive()
    readonly sizeId: EntityId<MenuItemSize>;

    @ApiProperty({ description: 'Amount being ordered. Positive.', example: 1 })
    @IsNumber()
    readonly quantity: number;

    @ApiProperty({
        description: CONTAINER_ORDER_MENU_ITEMS_DESCRIPTION,
        type: () => [OrderContainerItemRowDto],
        required: false,
        example: [
            {
                id: 7,
                containedMenuItemId: 3,
                containedItemSizeId: 4,
                quantity: 2,
            },
            { containedMenuItemId: 5, containedItemSizeId: 4, quantity: 1 },
        ],
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => OrderContainerItemRowDto)
    readonly containerOrderMenuItems?: OrderContainerItemRowDto[];
}

export const ORDERED_ITEMS_DESCRIPTION =
    "The full set of the order's items. A row without `id` creates an item; a row with `id` updates that item of this order (every field is required either way). Existing items missing from the array are deleted, with their contained items; `[]` deletes all of them, and omitting `orderedItems` (update) leaves them unchanged.";
