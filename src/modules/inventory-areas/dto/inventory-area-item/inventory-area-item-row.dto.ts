import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { NewInventoryItemSizeDto } from '../../../inventory-items/dto/inventory-item-size/new-inventory-item-size.dto';
import { InventoryItemSize } from '../../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItem } from '../../../inventory-items/entities/inventory-item.entity';
import { InventoryAreaItem } from '../../entities/inventory-area-item.entity';

/**
 * One counted line, as a row of a count's `countedInventoryItems` array.
 * Without `id` it creates a count item; with `id` it updates that existing
 * count item of the count. The size is exactly one of `countedItemSizeId`
 * (an existing size of the item) or `newItemSize` (a size to create on the
 * item); both or neither is `INCONSISTENT_STATE`.
 */
export class InventoryAreaItemRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing count item of this count, to update it. Omit to create a new one. Not allowed when creating the count.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<InventoryAreaItem>;

    @ApiProperty({
        description: 'Id of the counted InventoryItem.',
        example: 2,
    })
    @IsNumber()
    @IsPositive()
    @IsNotEmpty()
    readonly countedInventoryItemId: EntityId<InventoryItem>;

    @ApiProperty({
        description: 'How many of the size were counted.',
        example: 6,
    })
    @IsNumber()
    @IsNotEmpty()
    readonly amount: number;

    @ApiPropertyOptional({
        description:
            'Id of an existing size of the counted item. Send this or `newItemSize`, not both.',
        example: 3,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly countedItemSizeId?: EntityId<InventoryItemSize>;

    @ApiPropertyOptional({
        description:
            'A size to create on the counted item while counting (create-only, no `id`). Send this or `countedItemSizeId`, not both. Rows of one write with the same item, package, unit and measure amount share one new size, and one matching an existing size of the item reuses it.',
        type: () => NewInventoryItemSizeDto,
    })
    @IsOptional()
    @ValidateNested()
    @Type(() => NewInventoryItemSizeDto)
    readonly newItemSize?: NewInventoryItemSizeDto;
}

export const COUNTED_INVENTORY_ITEMS_DESCRIPTION =
    "The full set of the count's counted items. A row without `id` creates a count item; a row with `id` updates that count item of this count (every field is required either way). Existing count items missing from the array are deleted, `[]` deletes all of them, and omitting the array (update) leaves them unchanged.";
