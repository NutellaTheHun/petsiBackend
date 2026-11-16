import { SettingValueType } from '../entities/setting.entity';

/**
 * The exhaustive set of settings the backend understands. A write to any
 * `name` not listed here, or with a value that doesn't match the declared
 * `SettingValueType`, is rejected at the validator layer (see
 * `SettingValidator`) rather than failing silently at read time.
 */
export const SETTING_KEY_REGISTRY = {
    defaultTimezone: SettingValueType.String,
    taxRate: SettingValueType.Number,
    orderNumberPrefix: SettingValueType.String,
} satisfies Record<string, SettingValueType>;

export type SettingKey = keyof typeof SETTING_KEY_REGISTRY;

/**
 * The value each registered setting's global default row starts with.
 * `SettingsService.ensureGlobalDefaults` inserts any missing global row from
 * this map on application bootstrap, so every key always has a global
 * default; the owner changes the values afterward. Typed as a full Record so
 * registering a key without a default fails to compile.
 */
export const SETTING_GLOBAL_DEFAULTS: {
    [K in SettingKey]: string | number | boolean;
} = {
    defaultTimezone: 'America/New_York',
    taxRate: 0,
    orderNumberPrefix: '',
};

export function isRegisteredSettingKey(name: string): name is SettingKey {
    return Object.keys(SETTING_KEY_REGISTRY).includes(name);
}

export function getRegisteredValueType(
    name: string,
): SettingValueType | undefined {
    return isRegisteredSettingKey(name)
        ? SETTING_KEY_REGISTRY[name]
        : undefined;
}
