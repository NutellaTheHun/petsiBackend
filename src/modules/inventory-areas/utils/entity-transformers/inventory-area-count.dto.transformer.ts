import { plainToInstance } from 'class-transformer';
import { InventoryAreaCountDto } from '../../dto/inventory-area-count/inventory-area-count.dto';
import { InventoryAreaCount } from '../../entities/inventory-area-count.entity';
import { inventoryAreaItemToRowDto } from './inventory-area-item.dto.transformer';

/**
 * The full DTO echoing the count, `version` included, with every current
 * count item as a row (relations `inventoryArea`, `countedInventoryItems`,
 * `countedInventoryItems.countedInventoryItem` and
 * `countedInventoryItems.countedItemSize` must be loaded). `merge` replaces
 * fields, `countedInventoryItems` included. Internal callers and specs build
 * full requests through this.
 */
export function inventoryAreaCountToDto(
    inventoryAreaCount: InventoryAreaCount,
    merge: Partial<InventoryAreaCountDto> = {},
): InventoryAreaCountDto {
    return plainToInstance(InventoryAreaCountDto, {
        locationId: inventoryAreaCount.locationId,
        inventoryAreaId: inventoryAreaCount.inventoryArea.id,
        countedInventoryItems: inventoryAreaCount.countedInventoryItems.map(
            (item) => inventoryAreaItemToRowDto(item),
        ),
        version: inventoryAreaCount.version,
        ...merge,
    });
}
