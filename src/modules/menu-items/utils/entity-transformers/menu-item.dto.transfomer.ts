import { plainToInstance } from 'class-transformer';
import { MenuItemContainerItemRowDto } from '../../dto/menu-item-container-item/menu-item-container-item-row.dto';
import { UpdateMenuItemDto } from '../../dto/menu-item/update-menu-item.dto';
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
 * An update DTO echoing the stored menu item, with `merge` on top. When
 * `containerMenuItems` is loaded, its lines are echoed as full rows (the
 * full set) unless `merge` replaces them.
 */
export function menuItemToUpdateDto(
    menuItem: MenuItem,
    merge: Partial<UpdateMenuItemDto> = {},
): UpdateMenuItemDto {
    return plainToInstance(UpdateMenuItemDto, {
        name: menuItem.name,
        type: menuItem.type,
        categoryId: menuItem.category?.id ?? null,
        sizeIds: menuItem.sizes.map((size) => size.id),
        variableMaxAmount: menuItem.variableMaxAmount ?? null,
        ...(menuItem.containerMenuItems
            ? {
                  containerMenuItems: menuItem.containerMenuItems.map(
                      menuItemContainerItemToRowDto,
                  ),
              }
            : {}),
        ...merge,
    });
}
