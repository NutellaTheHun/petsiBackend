import { plainToInstance } from 'class-transformer';
import { SettingDto } from '../../dto/setting.dto';
import { Setting } from '../../entities/setting.entity';
import { deserializeSettingValue } from '../setting-value.util';

/**
 * The full DTO echoing the setting (its value deserialized), `version`
 * included. `merge` replaces fields. Internal callers and specs build full
 * requests through this.
 */
export function settingToDto(
    setting: Setting,
    merge: Partial<SettingDto> = {},
): SettingDto {
    return plainToInstance(SettingDto, {
        businessId: setting.businessId,
        name: setting.name,
        value: deserializeSettingValue(setting.valueType, setting.value),
        version: setting.version,
        ...merge,
    });
}
