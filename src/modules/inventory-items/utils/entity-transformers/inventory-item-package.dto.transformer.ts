import { plainToInstance } from 'class-transformer';
import { InventoryItemPackageDto } from '../../dto/inventory-item-package/inventory-item-package.dto';
import { InventoryItemPackage } from '../../entities/inventory-item-package.entity';

/**
 * The full DTO echoing the package, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function inventoryItemPackageToDto(
    entity: InventoryItemPackage,
    merge: Partial<InventoryItemPackageDto> = {},
): InventoryItemPackageDto {
    return plainToInstance(InventoryItemPackageDto, {
        businessId: entity.businessId,
        name: entity.name,
        version: entity.version,
        ...merge,
    });
}
