import { plainToInstance } from 'class-transformer';
import { UpdateInventoryItemDto } from '../../dto/inventory-item/update-inventory-item.dto';
import { InventoryItem } from '../../entities/inventory-item.entity';
import { inventoryItemSizeToRowDto } from './inventory-item-size.dto.transformer';

/**
 * An update DTO echoing the item, with every current size as a row (`sizes`
 * and `sizes.package` must be loaded). `merge` replaces fields, `sizes` included.
 */
export function inventoryItemToUpdateDto(
    inventoryItem: InventoryItem,
    merge: Partial<UpdateInventoryItemDto> = {},
): UpdateInventoryItemDto {
    return plainToInstance(UpdateInventoryItemDto, {
        name: inventoryItem.name,
        categoryId: inventoryItem.category?.id ?? null,
        vendorId: inventoryItem.vendor?.id ?? null,
        sizes: inventoryItem.sizes.map((size) =>
            inventoryItemSizeToRowDto(size),
        ),
        ...merge,
    });
}
