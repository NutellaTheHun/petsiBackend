import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Setting } from '../entities/setting.entity';

/**
 * Settings are one fixed row per registered key, shared by the whole test
 * database and kept by `SettingsService.ensureGlobalDefaults`, so specs read
 * the existing row rather than seeding one.
 */
@Injectable()
export class SettingTestUtil {
    constructor(
        @InjectRepository(Setting)
        private readonly settingRepo: Repository<Setting>,
    ) {}

    /** The row for `name`; throws if there is none. */
    public async getByName(name: string): Promise<Setting> {
        return this.settingRepo.findOneOrFail({ where: { name } });
    }
}
