import { plainToInstance } from 'class-transformer';
import { InventoryAreaItemRowDto } from '../../dto/inventory-area-item/inventory-area-item-row.dto';
import { InventoryAreaItem } from '../../entities/inventory-area-item.entity';

/**
 * An existing count item as the row that echoes it (`countedInventoryItem`
 * and `countedItemSize` must be loaded).
 */
export function inventoryAreaItemToRowDto(
    inventoryAreaItem: InventoryAreaItem,
    merge: Partial<InventoryAreaItemRowDto> = {},
): InventoryAreaItemRowDto {
    return plainToInstance(InventoryAreaItemRowDto, {
        id: inventoryAreaItem.id,
        countedInventoryItemId: inventoryAreaItem.countedInventoryItem.id,
        amount: inventoryAreaItem.amount,
        countedItemSizeId: inventoryAreaItem.countedItemSize.id,
        ...merge,
    });
}
