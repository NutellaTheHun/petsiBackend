import { plainToInstance } from 'class-transformer';
import { DynamicPropertyConfigDto } from '../../dto/dynamic-property-config/dynamic-property-config.dto';
import { DynamicPropertyConfig } from '../../entities/dynamic-property-config.entity';

/**
 * The full DTO echoing the config, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 * Needs `holderCategory` and `valueEntityCategory` loaded (both eager).
 */
export function dynamicPropertyConfigToDto(
    config: DynamicPropertyConfig,
    merge: Partial<DynamicPropertyConfigDto> = {},
): DynamicPropertyConfigDto {
    return plainToInstance(DynamicPropertyConfigDto, {
        holderEntityType: config.holderEntityType,
        holderCategoryId: config.holderCategory?.id ?? null,
        propertyName: config.propertyName,
        valueType: config.valueType,
        valueEntityType: config.valueEntityType,
        valueEntityCategoryId: config.valueEntityCategory?.id ?? null,
        version: config.version,
        ...merge,
    });
}
