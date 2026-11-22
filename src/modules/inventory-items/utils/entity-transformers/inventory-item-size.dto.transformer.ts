import { plainToInstance } from 'class-transformer';
import { InventoryItemSizeRowDto } from '../../dto/inventory-item-size/inventory-item-size-row.dto';
import { InventoryItemSize } from '../../entities/inventory-item-size.entity';

/** An existing size as the row that echoes it (`package` must be loaded). */
export function inventoryItemSizeToRowDto(
    inventoryItemSize: InventoryItemSize,
    merge: Partial<InventoryItemSizeRowDto> = {},
): InventoryItemSizeRowDto {
    return plainToInstance(InventoryItemSizeRowDto, {
        id: inventoryItemSize.id,
        packageId: inventoryItemSize.package.id,
        unit: inventoryItemSize.unit,
        measureAmount: inventoryItemSize.measureAmount,
        cost: inventoryItemSize.cost
            ? parseFloat(inventoryItemSize.cost)
            : null,
        ...merge,
    });
}
