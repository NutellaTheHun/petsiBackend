import { plainToInstance } from 'class-transformer';
import { TemplateDto } from '../../dto/template/template.dto';
import { Template } from '../../entities/template.entity';
import { templateMenuItemToRowDto } from './template-menu-item.dto.transformer';

/**
 * The full DTO echoing the template, `version` included, with its template
 * items (which must be loaded with their menu items) as the full set of
 * rows. `merge` replaces fields, including the whole `templateMenuItems`
 * array. Internal callers and specs build full requests through this.
 */
export function templateToDto(
    template: Template,
    merge: Partial<TemplateDto> = {},
): TemplateDto {
    return plainToInstance(TemplateDto, {
        businessId: template.businessId,
        name: template.name,
        templateMenuItems: template.templateMenuItems.map((t) =>
            templateMenuItemToRowDto(t),
        ),
        version: template.version,
        ...merge,
    });
}
