import { plainToInstance } from 'class-transformer';
import { InventoryItemCategoryDto } from '../../dto/inventory-item-category/inventory-item-category.dto';
import { InventoryItemCategory } from '../../entities/inventory-item-category.entity';

/**
 * The full DTO echoing the category, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function inventoryItemCategoryToDto(
    entity: InventoryItemCategory,
    merge: Partial<InventoryItemCategoryDto> = {},
): InventoryItemCategoryDto {
    return plainToInstance(InventoryItemCategoryDto, {
        businessId: entity.businessId,
        name: entity.name,
        version: entity.version,
        ...merge,
    });
}
