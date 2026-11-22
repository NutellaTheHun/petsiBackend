import { plainToInstance } from 'class-transformer';
import { UpdateTemplateDto } from '../../dto/template/update-template.dto';
import { Template } from '../../entities/template.entity';
import { templateMenuItemToRowDto } from './template-menu-item.dto.transformer';

/**
 * An update echoing the template, with its template items (which must be
 * loaded with their menu items) as the full set of rows. `merge` replaces
 * fields, including the whole `templateMenuItems` array.
 */
export function templateToUpdateDto(
    template: Template,
    merge: Partial<UpdateTemplateDto> = {},
): UpdateTemplateDto {
    return plainToInstance(UpdateTemplateDto, {
        name: template.name,
        templateMenuItems: (template.templateMenuItems ?? []).map((t) =>
            templateMenuItemToRowDto(t),
        ),
        ...merge,
    });
}
