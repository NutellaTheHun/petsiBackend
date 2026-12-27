import { plainToInstance } from 'class-transformer';
import { TemplateMenuItemRowDto } from '../../dto/template-menu-item/template-menu-item-row.dto';
import { TemplateMenuItem } from '../../entities/template-menu-item.entity';

/**
 * A row echoing an existing template item (its `menuItem` must be loaded,
 * or at least carry its id). `merge` replaces fields.
 */
export function templateMenuItemToRowDto(
    templateMenuItem: TemplateMenuItem,
    merge: Partial<TemplateMenuItemRowDto> = {},
): TemplateMenuItemRowDto {
    return plainToInstance(TemplateMenuItemRowDto, {
        id: templateMenuItem.id,
        displayName: templateMenuItem.displayName,
        menuItemId: templateMenuItem.menuItem.id,
        tablePosIndex: templateMenuItem.tablePosIndex,
        ...merge,
    });
}
