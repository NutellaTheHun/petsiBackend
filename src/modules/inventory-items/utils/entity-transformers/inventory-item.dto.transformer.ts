import { plainToInstance } from 'class-transformer';
import { InventoryItemDto } from '../../dto/inventory-item/inventory-item.dto';
import { InventoryItem } from '../../entities/inventory-item.entity';
import { inventoryItemSizeToRowDto } from './inventory-item-size.dto.transformer';

/**
 * The full DTO echoing the item, `version` included, with every current
 * size as a row (`category`, `vendor`, `sizes` and `sizes.package` must be
 * loaded). `merge` replaces fields, `sizes` included. Internal callers and
 * specs build full requests through this.
 */
export function inventoryItemToDto(
    inventoryItem: InventoryItem,
    merge: Partial<InventoryItemDto> = {},
): InventoryItemDto {
    return plainToInstance(InventoryItemDto, {
        businessId: inventoryItem.businessId,
        name: inventoryItem.name,
        categoryId: inventoryItem.category?.id ?? null,
        vendorId: inventoryItem.vendor?.id ?? null,
        sizes: inventoryItem.sizes.map((size) =>
            inventoryItemSizeToRowDto(size),
        ),
        version: inventoryItem.version,
        ...merge,
    });
}
