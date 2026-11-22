import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import { InventoryItemCategory } from '../../entities/inventory-item-category.entity';
import { InventoryItemVendor } from '../../entities/inventory-item-vendor.entity';
import {
    INVENTORY_ITEM_SIZES_DESCRIPTION,
    InventoryItemSizeRowDto,
} from '../inventory-item-size/inventory-item-size-row.dto';

export class CreateInventoryItemDto {
    @ApiProperty({
        description:
            'Id of the Business the item belongs to. Set once on create; it never changes business.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of InventoryItem entity.',
        example: 'Evaporated Milk',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiPropertyOptional({
        description: 'Id of InventoryItemCategory entity.',
        example: 1,
        type: 'number',
        nullable: true,
    })
    @IsNumber()
    @IsPositive()
    @IsOptional()
    readonly categoryId?: EntityId<InventoryItemCategory> | null;

    @ApiPropertyOptional({
        description: 'Id of InventoryItemVendor entity.',
        example: 2,
        type: 'number',
        nullable: true,
    })
    @IsNumber()
    @IsPositive()
    @IsOptional()
    readonly vendorId?: EntityId<InventoryItemVendor> | null;

    @ApiProperty({
        description: `${INVENTORY_ITEM_SIZES_DESCRIPTION} On create, rows have no \`id\`.`,
        type: [InventoryItemSizeRowDto],
        example: [
            {
                unit: 'lb',
                measureAmount: 2,
                packageId: 3,
                cost: 4.99,
            },
        ],
    })
    @IsNotEmpty()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => InventoryItemSizeRowDto)
    readonly sizes: InventoryItemSizeRowDto[];
}
