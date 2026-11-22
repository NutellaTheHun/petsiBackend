import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { InventoryItemCategory } from '../../entities/inventory-item-category.entity';
import { InventoryItemVendor } from '../../entities/inventory-item-vendor.entity';
import {
    INVENTORY_ITEM_SIZES_DESCRIPTION,
    InventoryItemSizeRowDto,
} from '../inventory-item-size/inventory-item-size-row.dto';

export class UpdateInventoryItemDto {
    @ApiProperty({
        description: 'Name of InventoryItem entity.',
        example: 'Sliced Almonds',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        description: 'Id of InventoryItemCategory entity.',
        example: 1,
        type: 'number',
        nullable: true,
    })
    @IsNumber()
    @IsPositive()
    @IsOptional()
    readonly categoryId?: EntityId<InventoryItemCategory> | null;

    @ApiProperty({
        example: 2,
        description: 'Id of InventoryItemVendor entity.',
        type: 'number',
        nullable: true,
    })
    @IsNumber()
    @IsPositive()
    @IsOptional()
    readonly vendorId?: EntityId<InventoryItemVendor> | null;

    @ApiPropertyOptional({
        description: INVENTORY_ITEM_SIZES_DESCRIPTION,
        type: [InventoryItemSizeRowDto],
        example: [
            {
                id: 1,
                packageId: 4,
                unit: 'lb',
                measureAmount: 3,
                cost: 5.99,
            },
            {
                packageId: 10,
                unit: 'oz',
                measureAmount: 9,
                cost: null,
            },
        ],
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => InventoryItemSizeRowDto)
    readonly sizes?: InventoryItemSizeRowDto[];
}
