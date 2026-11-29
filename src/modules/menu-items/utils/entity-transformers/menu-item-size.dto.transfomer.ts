import { plainToInstance } from 'class-transformer';
import { MenuItemSizeDto } from '../../dto/menu-item-size/menu-item-size.dto';
import { MenuItemSize } from '../../entities/menu-item-size.entity';

/**
 * The full DTO echoing the size, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function menuItemSizeToDto(
    entity: MenuItemSize,
    merge: Partial<MenuItemSizeDto> = {},
): MenuItemSizeDto {
    return plainToInstance(MenuItemSizeDto, {
        businessId: entity.businessId,
        name: entity.name,
        version: entity.version,
        ...merge,
    });
}
