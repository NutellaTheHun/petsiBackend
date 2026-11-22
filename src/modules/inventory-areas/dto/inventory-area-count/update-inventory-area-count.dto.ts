import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { InventoryArea } from '../../entities/inventory-area.entity';
import {
    COUNTED_INVENTORY_ITEMS_DESCRIPTION,
    InventoryAreaItemRowDto,
} from '../inventory-area-item/inventory-area-item-row.dto';

export class UpdateInventoryAreaCountDto {
    @ApiProperty({
        description: 'Id for Inventory-Area entity.',
        example: 1,
    })
    @IsNumber()
    @IsNotEmpty()
    readonly inventoryAreaId: EntityId<InventoryArea>;

    @ApiPropertyOptional({
        description: COUNTED_INVENTORY_ITEMS_DESCRIPTION,
        type: [InventoryAreaItemRowDto],
        example: [
            {
                id: 1,
                countedInventoryItemId: 4,
                amount: 5,
                countedItemSizeId: 6,
            },
            { countedInventoryItemId: 7, amount: 8, countedItemSizeId: 9 },
        ],
    })
    @IsOptional()
    @IsArray()
    @Type(() => InventoryAreaItemRowDto)
    @ValidateNested({ each: true })
    readonly countedInventoryItems?: InventoryAreaItemRowDto[];
}
