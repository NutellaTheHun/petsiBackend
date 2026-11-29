import { plainToInstance } from 'class-transformer';
import { MenuItemCategoryDto } from '../../dto/menu-item-category/menu-item-category.dto';
import { MenuItemCategory } from '../../entities/menu-item-category.entity';

/**
 * The full DTO echoing the category, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function menuItemCategoryToDto(
    entity: MenuItemCategory,
    merge: Partial<MenuItemCategoryDto> = {},
): MenuItemCategoryDto {
    return plainToInstance(MenuItemCategoryDto, {
        businessId: entity.businessId,
        name: entity.name,
        version: entity.version,
        ...merge,
    });
}
