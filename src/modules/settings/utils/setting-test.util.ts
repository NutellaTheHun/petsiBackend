import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Setting, SettingValueType } from '../entities/setting.entity';
import { SettingValue, serializeSettingValue } from './setting-value.util';

@Injectable()
export class SettingTestUtil {
    constructor(
        @InjectRepository(Setting)
        private readonly settingRepo: Repository<Setting>,
    ) {}

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.

    /**
     * Saves a setting row: a business override, or the global default when
     * `businessId` is null. Global defaults are one per name across the whole
     * database, and `SettingsService.ensureGlobalDefaults` keeps one for every
     * registered key, so specs read the existing global row with
     * {@link getGlobalDefault} rather than seeding a second one.
     */
    public async seedSetting(
        businessId: number | null,
        name: string,
        valueType: SettingValueType,
        value: SettingValue,
    ): Promise<Setting> {
        const entity = this.settingRepo.create({
            businessId,
            name,
            valueType,
            value: serializeSettingValue(valueType, value),
        });
        return await this.settingRepo.save(entity);
    }

    /** The global default row for `name`; throws if there is none. */
    public async getGlobalDefault(name: string): Promise<Setting> {
        return this.settingRepo.findOneOrFail({
            where: { businessId: IsNull(), name },
        });
    }
}
