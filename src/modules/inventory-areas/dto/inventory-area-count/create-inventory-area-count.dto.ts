import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsNotEmpty, IsNumber, ValidateNested } from 'class-validator';
import { EntityId } from '../../../../common/types';
import { InventoryArea } from '../../entities/inventory-area.entity';
import {
    COUNTED_INVENTORY_ITEMS_DESCRIPTION,
    InventoryAreaItemRowDto,
} from '../inventory-area-item/inventory-area-item-row.dto';

export class CreateInventoryAreaCountDto {
    @ApiProperty({
        description: 'Id for InventoryArea entity.',
        example: 1,
    })
    @IsNumber()
    @IsNotEmpty()
    readonly inventoryAreaId: EntityId<InventoryArea>;

    @ApiProperty({
        description: COUNTED_INVENTORY_ITEMS_DESCRIPTION,
        type: [InventoryAreaItemRowDto],
        example: [
            { countedInventoryItemId: 1, amount: 2, countedItemSizeId: 3 },
            {
                countedInventoryItemId: 4,
                amount: 1,
                newItemSize: {
                    packageId: 7,
                    unit: 'lb',
                    measureAmount: 6,
                    cost: 8.99,
                },
            },
        ],
    })
    @IsNotEmpty()
    @IsArray()
    @Type(() => InventoryAreaItemRowDto)
    @ValidateNested({ each: true })
    readonly countedInventoryItems: InventoryAreaItemRowDto[];
}
