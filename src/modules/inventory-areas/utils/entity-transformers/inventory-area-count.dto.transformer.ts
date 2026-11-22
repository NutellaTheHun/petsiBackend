import { plainToInstance } from 'class-transformer';
import { UpdateInventoryAreaCountDto } from '../../dto/inventory-area-count/update-inventory-area-count.dto';
import { InventoryAreaCount } from '../../entities/inventory-area-count.entity';
import { inventoryAreaItemToRowDto } from './inventory-area-item.dto.transformer';

/**
 * An existing count as the update that echoes it: its area and its full set
 * of count items (relations `inventoryArea`, `countedInventoryItems`,
 * `countedInventoryItems.countedInventoryItem` and
 * `countedInventoryItems.countedItemSize` must be loaded).
 */
export function inventoryAreaCountToUpdateDto(
    inventoryAreaCount: InventoryAreaCount,
    merge: Partial<UpdateInventoryAreaCountDto> = {},
): UpdateInventoryAreaCountDto {
    return plainToInstance(UpdateInventoryAreaCountDto, {
        inventoryAreaId: inventoryAreaCount.inventoryArea.id,
        countedInventoryItems: inventoryAreaCount.countedInventoryItems.map(
            (item) => inventoryAreaItemToRowDto(item),
        ),
        ...merge,
    });
}
