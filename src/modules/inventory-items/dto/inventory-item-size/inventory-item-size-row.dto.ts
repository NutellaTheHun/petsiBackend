import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsPositive } from 'class-validator';
import { EntityId } from '../../../../common/types';
import { InventoryItemSize } from '../../entities/inventory-item-size.entity';
import { NewInventoryItemSizeDto } from './new-inventory-item-size.dto';

/**
 * One size of an inventory item, as a row of the item's `sizes` array.
 * Without `id` it creates a size; with `id` it updates that existing size of
 * the item. Every other field (from `NewInventoryItemSizeDto`) is required on
 * both, so each row is a full size.
 */
export class InventoryItemSizeRowDto extends NewInventoryItemSizeDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing size of this inventory item, to update it. Omit to create a new size. Not allowed when creating the item.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<InventoryItemSize>;
}

export const INVENTORY_ITEM_SIZES_DESCRIPTION =
    "The full set of the item's sizes. A row without `id` creates a size; a row with `id` updates that size of this item (every field is required either way). Existing sizes missing from the array are deleted, `[]` deletes all of them, and omitting `sizes` leaves them unchanged. A size counted in an inventory count can't be removed (`IN_USE`).";
