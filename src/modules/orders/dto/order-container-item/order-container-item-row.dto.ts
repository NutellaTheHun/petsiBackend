import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsPositive } from 'class-validator';
import { EntityId } from '../../../../common/types';
import { MenuItemSize } from '../../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../../menu-items/entities/menu-item.entity';
import { OrderContainerItem } from '../../entities/order-container-item.entity';

/**
 * One contained item of an order item, as a row of the order item's
 * `containerOrderMenuItems` array. Without `id` it creates a contained item;
 * with `id` it updates that existing contained item of the order item. Every
 * other field is required on every row. A contained item takes its order's
 * location.
 */
export class OrderContainerItemRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing contained item of this order item, to update it. Omit to create one. Not allowed on a new order item.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<OrderContainerItem>;

    @ApiProperty({
        description:
            "Id of the contained MenuItem, of type single, in the order location's business. It and its size must be one of the ordered container's lines for the ordered size.",
        example: 3,
    })
    @IsInt()
    @IsPositive()
    readonly containedMenuItemId: EntityId<MenuItem>;

    @ApiProperty({
        description:
            'Id of the contained item’s size. Must be valid for the contained item in the ordered container and size.',
        example: 4,
    })
    @IsInt()
    @IsPositive()
    readonly containedItemSizeId: EntityId<MenuItemSize>;

    @ApiProperty({
        description:
            'How many of the contained item and size. Positive; on a variable-max container the quantities of an order item sum to `variableMaxAmount`.',
        example: 2,
    })
    @IsNumber()
    readonly quantity: number;
}

export const CONTAINER_ORDER_MENU_ITEMS_DESCRIPTION =
    "The full set of the order item's contained items (only for a container menu item). A row without `id` creates one; a row with `id` updates that contained item of this order item (every field is required either way). Existing contained items missing from the array are deleted, `[]` deletes all of them (and is the value for a non-container item). Required on every row: leaving it out is a 400.";
