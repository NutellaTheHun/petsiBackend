import { plainToInstance } from 'class-transformer';
import { InventoryItemVendorDto } from '../../dto/inventory-item-vendor/inventory-item-vendor.dto';
import { InventoryItemVendor } from '../../entities/inventory-item-vendor.entity';

/**
 * The full DTO echoing the vendor, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function inventoryItemVendorToDto(
    entity: InventoryItemVendor,
    merge: Partial<InventoryItemVendorDto> = {},
): InventoryItemVendorDto {
    return plainToInstance(InventoryItemVendorDto, {
        businessId: entity.businessId,
        name: entity.name,
        version: entity.version,
        ...merge,
    });
}
