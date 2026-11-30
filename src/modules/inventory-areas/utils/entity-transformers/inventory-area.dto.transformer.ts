import { plainToInstance } from 'class-transformer';
import { InventoryAreaDto } from '../../dto/inventory-area/inventory-area.dto';
import { InventoryArea } from '../../entities/inventory-area.entity';

/**
 * The full DTO echoing the area, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function inventoryAreaToDto(
    inventoryArea: InventoryArea,
    merge: Partial<InventoryAreaDto> = {},
): InventoryAreaDto {
    return plainToInstance(InventoryAreaDto, {
        locationId: inventoryArea.locationId,
        name: inventoryArea.name,
        version: inventoryArea.version,
        ...merge,
    });
}
