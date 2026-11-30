import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsDefined,
    IsInt,
    IsOptional,
    IsPositive,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Location } from '../../../locations/entities/location.entity';
import { InventoryArea } from '../../entities/inventory-area.entity';
import {
    COUNTED_INVENTORY_ITEMS_DESCRIPTION,
    InventoryAreaItemRowDto,
} from '../inventory-area-item/inventory-area-item-row.dto';

/**
 * The full inventory count, for both `POST` and `PUT`. Every field is
 * required, and `countedInventoryItems` is the full set. `version` is
 * required on `PUT` and ignored on `POST`.
 */
export class InventoryAreaCountDto {
    @ApiProperty({
        description:
            "Id of the Location the count belongs to: the area's location. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`).",
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly locationId: EntityId<Location>;

    @ApiProperty({
        description:
            "Id of the InventoryArea counted. Must be an area of the count's location; on update it may change to another area of that location.",
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly inventoryAreaId: EntityId<InventoryArea>;

    @ApiProperty({
        description: `${COUNTED_INVENTORY_ITEMS_DESCRIPTION} On create, rows have no \`id\`.`,
        type: [InventoryAreaItemRowDto],
        example: [
            {
                id: 1,
                countedInventoryItemId: 4,
                amount: 5,
                countedItemSizeId: 6,
            },
            {
                countedInventoryItemId: 7,
                amount: 1,
                newItemSize: {
                    packageId: 8,
                    unit: 'lb',
                    measureAmount: 6,
                    cost: 8.99,
                },
            },
        ],
    })
    @IsDefined()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => InventoryAreaItemRowDto)
    readonly countedInventoryItems: InventoryAreaItemRowDto[];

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
