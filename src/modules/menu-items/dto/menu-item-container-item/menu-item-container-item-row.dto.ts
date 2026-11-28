import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsPositive } from 'class-validator';
import { EntityId } from '../../../../common/types';
import { MenuItemContainerItem } from '../../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../entities/menu-item-size.entity';
import { MenuItem } from '../../entities/menu-item.entity';

/**
 * One container line of a menu item, as a row of the menu item's
 * `containerMenuItems` array. Without `id` it creates a line; with `id` it
 * updates that existing line of the menu item. Every other field is required
 * on every row. A line takes its menu item's business.
 */
export class MenuItemContainerItemRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing container line of this menu item, to update it. Omit to create a new line. Not allowed when creating the menu item.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<MenuItemContainerItem>;

    @ApiProperty({
        description:
            'Id of the container size the line belongs to. Must be one of the menu item’s own sizes.',
        example: 6,
    })
    @IsInt()
    @IsPositive()
    readonly parentItemSizeId: EntityId<MenuItemSize>;

    @ApiProperty({
        description:
            "Id of the contained MenuItem, of type single and in the menu item's business. Not the menu item itself.",
        example: 3,
    })
    @IsInt()
    @IsPositive()
    readonly containedMenuItemId: EntityId<MenuItem>;

    @ApiProperty({
        description:
            'Id of the contained item’s size. Must be one of the contained item’s sizes.',
        example: 4,
    })
    @IsInt()
    @IsPositive()
    readonly containedItemSizeId: EntityId<MenuItemSize>;

    @ApiProperty({
        description:
            'How many of the contained item and size the line holds. Positive; on a variable-max container it must equal `variableMaxAmount`.',
        example: 2,
    })
    @IsNumber()
    readonly quantity: number;
}

export const CONTAINER_MENU_ITEMS_DESCRIPTION =
    "The full set of the menu item's container lines. A row without `id` creates a line; a row with `id` updates that line of this menu item (every field is required either way). Existing lines missing from the array are deleted, `[]` deletes all of them, and omitting `containerMenuItems` (update) leaves them unchanged. Only a container may have lines.";
