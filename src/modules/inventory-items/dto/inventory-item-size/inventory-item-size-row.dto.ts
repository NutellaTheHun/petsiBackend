import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsIn,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    ValidateIf,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { AppUnit, UNITS } from '../../../../common/units';
import { InventoryItemPackage } from '../../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../../entities/inventory-item-size.entity';

/**
 * One size of an inventory item, as a row of the item's `sizes` array.
 * Without `id` it creates a size; with `id` it updates that existing size of
 * the item. Every other field is required on both, so each row is a full size.
 */
export class InventoryItemSizeRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing size of this inventory item, to update it. Omit to create a new size. Not allowed when creating the item.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<InventoryItemSize>;

    @ApiProperty({
        description: 'Id of InventoryItemPackage entity.',
        example: 3,
    })
    @IsNumber()
    @IsPositive()
    @IsNotEmpty()
    readonly packageId: EntityId<InventoryItemPackage>;

    @ApiProperty({
        description: 'Unit symbol for this size (e.g. "lb", "oz", "ea").',
        example: 'lb',
    })
    @IsIn(Object.values(UNITS))
    @IsNotEmpty()
    readonly unit: AppUnit;

    @ApiProperty({
        description: 'The quantity of the unit.',
        example: 10,
    })
    @IsNumber()
    @IsNotEmpty()
    readonly measureAmount: number;

    @ApiProperty({
        description: 'Price paid for this size. Required; `null` for no cost.',
        example: 4.99,
        type: 'number',
        nullable: true,
    })
    @ValidateIf((_, value) => value !== null)
    @IsNumber({ maxDecimalPlaces: 2 })
    readonly cost: number | null;
}

export const INVENTORY_ITEM_SIZES_DESCRIPTION =
    "The full set of the item's sizes. A row without `id` creates a size; a row with `id` updates that size of this item (every field is required either way). Existing sizes missing from the array are deleted, `[]` deletes all of them, and omitting `sizes` leaves them unchanged. A size counted in an inventory count can't be removed (`IN_USE`).";
