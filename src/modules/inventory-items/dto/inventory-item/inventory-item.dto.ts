import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsDefined,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { RequiredNullable } from '../../../../common/decorators/RequiredNullable';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import { InventoryItemCategory } from '../../entities/inventory-item-category.entity';
import { InventoryItemVendor } from '../../entities/inventory-item-vendor.entity';
import {
    INVENTORY_ITEM_SIZES_DESCRIPTION,
    InventoryItemSizeRowDto,
} from '../inventory-item-size/inventory-item-size-row.dto';

/**
 * The full inventory item, for both `POST` and `PUT`. Every field is
 * required (nullable ones too: `null` clears them), and `sizes` is the full
 * set. `version` is required on `PUT` and ignored on `POST`.
 */
export class InventoryItemDto {
    @ApiProperty({
        description:
            'Id of the Business the item belongs to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`).',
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

    @ApiProperty({
        description:
            'Id of InventoryItemCategory entity. Required; `null` for none.',
        example: 1,
        type: 'number',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    @IsPositive()
    readonly categoryId: EntityId<InventoryItemCategory> | null;

    @ApiProperty({
        description:
            'Id of InventoryItemVendor entity. Required; `null` for none.',
        example: 2,
        type: 'number',
        nullable: true,
    })
    @RequiredNullable()
    @IsNumber()
    @IsPositive()
    readonly vendorId: EntityId<InventoryItemVendor> | null;

    @ApiProperty({
        description: `${INVENTORY_ITEM_SIZES_DESCRIPTION} On create, rows have no \`id\`.`,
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
    @IsDefined()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => InventoryItemSizeRowDto)
    readonly sizes: InventoryItemSizeRowDto[];

    @ApiPropertyOptional({
        description:
            'The version last read. Required on update (a stale value is 409 `VERSION_CONFLICT`); ignored on create.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly version?: number;
}
