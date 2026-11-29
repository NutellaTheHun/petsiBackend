import { plainToInstance } from 'class-transformer';
import { MenuItemContainerItemRowDto } from '../../dto/menu-item-container-item/menu-item-container-item-row.dto';
import { MenuItemDto } from '../../dto/menu-item/menu-item.dto';
import { MenuItemContainerItem } from '../../entities/menu-item-container-item.entity';
import { MenuItem } from '../../entities/menu-item.entity';

/**
 * A container line as a full row (with its `id`). Needs `parentItemSize`,
 * `containedMenuItem` and `containedItemSize` loaded.
 */
export function menuItemContainerItemToRowDto(
    line: MenuItemContainerItem,
): MenuItemContainerItemRowDto {
    return plainToInstance(MenuItemContainerItemRowDto, {
        id: line.id,
        parentItemSizeId: line.parentItemSize.id,
        containedMenuItemId: line.containedMenuItem.id,
        containedItemSizeId: line.containedItemSize.id,
        quantity: Number(line.quantity),
    });
}

/**
 * The full DTO echoing the stored menu item, `version` included, with
 * `merge` on top (it replaces fields, arrays included). Needs `sizes` and
 * `containerMenuItems` (with `parentItemSize`, `containedMenuItem` and
 * `containedItemSize`) loaded; `category` and `dynamicPropertyValues` are
 * eager. Internal callers and specs build full requests through this.
 *
 * Throws when `containerMenuItems` isn't loaded: echoing `[]` instead would
 * delete every line.
 */
export function menuItemToDto(
    menuItem: MenuItem,
    merge: Partial<MenuItemDto> = {},
): MenuItemDto {
    if (!menuItem.containerMenuItems && !('containerMenuItems' in merge)) {
        throw new Error(
            'menuItemToDto: containerMenuItems must be loaded (or merged)',
        );
    }
    return plainToInstance(MenuItemDto, {
        businessId: menuItem.businessId,
        name: menuItem.name,
        type: menuItem.type,
        categoryId: menuItem.category?.id ?? null,
        sizeIds: menuItem.sizes.map((size) => size.id),
        containerMenuItems: (menuItem.containerMenuItems ?? []).map(
            menuItemContainerItemToRowDto,
        ),
        variableMaxAmount: menuItem.variableMaxAmount ?? null,
        dynamicProperties: (menuItem.dynamicProperties ?? []).map((dp) => ({
            configId: dp.configId,
            value: dp.value,
        })),
        version: menuItem.version,
        ...merge,
    });
}
