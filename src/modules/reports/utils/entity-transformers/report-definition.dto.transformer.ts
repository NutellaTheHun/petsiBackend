import { plainToInstance } from 'class-transformer';
import { ReportDefinitionDto } from '../../dto/report-definition.dto';
import { ReportDefinition } from '../../entities/report-definition.entity';

/**
 * The full DTO echoing the definition, `version` included. `merge` replaces
 * fields. Specs and internal callers build full requests through this.
 */
export function reportDefinitionToDto(
    definition: ReportDefinition,
    merge: Partial<ReportDefinitionDto> = {},
): ReportDefinitionDto {
    return plainToInstance(ReportDefinitionDto, {
        name: definition.name,
        visibility: definition.visibility,
        showHeader: definition.showHeader,
        params: definition.params,
        sections: definition.sections,
        version: definition.version,
        ...merge,
    });
}
