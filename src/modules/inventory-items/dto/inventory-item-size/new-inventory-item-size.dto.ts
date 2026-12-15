import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsNumber, IsPositive } from 'class-validator';
import { RequiredNullable } from '../../../../common/decorators/RequiredNullable';
import { EntityId } from '../../../../common/types';
import { AppUnit, UNITS } from '../../../../common/units';
import { InventoryItemPackage } from '../../entities/inventory-item-package.entity';

/**
 * The fields of a new inventory item size, every one required. It has no
 * `id`: it's the shape a count row's `newItemSize` takes (create-only), and
 * the base of `InventoryItemSizeRowDto`.
 */
export class NewInventoryItemSizeDto {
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
    @RequiredNullable()
    @IsNumber({ maxDecimalPlaces: 2 })
    readonly cost: number | null;
}
