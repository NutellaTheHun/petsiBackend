import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { AppHttpException } from '../../../common/exceptions/app-http-exception';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { SettingDto } from '../dto/setting.dto';
import { Setting, SettingValueType } from '../entities/setting.entity';
import { settingToDto } from '../utils/entity-transformers/setting.dto.transformer';
import {
    SETTING_DEFAULTS,
    SETTING_KEY_REGISTRY,
} from '../utils/setting-key.registry';
import {
    deserializeSettingValue,
    serializeSettingValue,
} from '../utils/setting-value.util';
import { SettingTestUtil } from '../utils/setting-test.util';
import { getSettingsTestingModule } from '../utils/settings-testing.module';
import { SettingsService } from './settings.service';

const P = `t${Date.now()}`;

/**
 * Settings are one row per registered key, shared by the whole test
 * database. This file reads and edits those rows, and restores every value it
 * changes.
 */
describe('SettingsService', () => {
    let testingUtil: SettingTestUtil;
    let service: SettingsService;
    let settingRepo: Repository<Setting>;

    /** Writes `value` straight to the row for `name`, bypassing the service. */
    const setRaw = async (name: string, value: string) => {
        await settingRepo.update({ name }, { value });
    };

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule();
        testingUtil = module.get<SettingTestUtil>(SettingTestUtil);
        service = module.get<SettingsService>(SettingsService);
        settingRepo = module.get(getRepositoryToken(Setting));

        await service.ensureGlobalDefaults();
    });

    it('findOne throws NotFoundException for a non-existent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('bootstrap (ensureGlobalDefaults)', () => {
        it('every registered key has exactly one row', async () => {
            const rows = await settingRepo.find();
            for (const name of Object.keys(SETTING_KEY_REGISTRY)) {
                expect(rows.filter((r) => r.name === name)).toHaveLength(1);
            }
        });

        it('creates a missing registry row and leaves an existing value untouched', async () => {
            const missing = await testingUtil.getByName('orderNumberPrefix');
            const kept = await testingUtil.getByName('defaultTimezone');
            await settingRepo.delete(missing.id);
            await setRaw('defaultTimezone', `${P}/Zone`);
            try {
                await service.ensureGlobalDefaults();

                const recreated =
                    await testingUtil.getByName('orderNumberPrefix');
                expect(recreated.valueType).toBe(SettingValueType.String);
                expect(recreated.value).toBe(
                    serializeSettingValue(
                        SettingValueType.String,
                        SETTING_DEFAULTS.orderNumberPrefix,
                    ),
                );

                const after = await testingUtil.getByName('defaultTimezone');
                expect(after.id).toBe(kept.id);
                expect(after.value).toBe(`${P}/Zone`);
            } finally {
                await setRaw('orderNumberPrefix', missing.value);
                await setRaw('defaultTimezone', kept.value);
            }
        });
    });

    describe('update', () => {
        let row: Setting;
        let original: string;

        beforeAll(async () => {
            row = await testingUtil.getByName('taxRate');
            original = row.value;
        });

        afterAll(async () => {
            await setRaw('taxRate', original);
        });

        it('re-serializes the value against the stored valueType and returns the next version', async () => {
            const updated = await service.update(
                row.id,
                settingToDto(row, { value: 0.0925 }),
            );
            expect(updated.version).toBe(row.version + 1);
            const reloaded = await settingRepo.findOneOrFail({
                where: { id: row.id },
            });
            expect(reloaded.value).toBe('0.0925');
            row = reloaded;
        });

        it('a stale version is VERSION_CONFLICT and leaves the row untouched', async () => {
            await expect(
                service.update(
                    row.id,
                    settingToDto(row, { value: 0.5, version: row.version - 1 }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await settingRepo.findOneOrFail({
                where: { id: row.id },
            });
            expect(after.value).toBe('0.0925');
            expect(after.version).toBe(row.version);
        });

        it('a value of the wrong type is a ValidationException', async () => {
            try {
                await service.update(
                    row.id,
                    settingToDto(row, { value: 'not-a-number' }),
                );
                throw new Error('expected ValidationException');
            } catch (e) {
                expect(e).toBeInstanceOf(ValidationException);
                expectValidationErrorPayload(
                    (e as ValidationException).errors,
                    [],
                    createValidationErrorPayload(
                        'INCONSISTENT_STATE',
                        undefined,
                        ['value'],
                    ),
                );
            }
        });
    });

    it('create rejects a second row for a registered key', async () => {
        await expect(
            service.create(
                plainToInstance(SettingDto, { name: 'taxRate', value: 0.09 }),
            ),
        ).rejects.toThrow(ValidationException);
    });

    it('remove is rejected: every key keeps its row', async () => {
        const row = await testingUtil.getByName('taxRate');
        await expect(service.remove(row.id)).rejects.toThrow(AppHttpException);
        expect(await settingRepo.findOneBy({ id: row.id })).not.toBeNull();
    });

    describe('typed accessors', () => {
        it('read the stored value', async () => {
            const row = await testingUtil.getByName('taxRate');
            expect(await service.getNumber('taxRate')).toBe(
                deserializeSettingValue(row.valueType, row.value),
            );
            const tz = await testingUtil.getByName('defaultTimezone');
            expect(await service.getString('defaultTimezone')).toBe(tz.value);
        });

        it('throw for an unregistered key', async () => {
            await expect(service.getString(`${P}-bogus`)).rejects.toThrow(
                AppHttpException,
            );
        });

        it('throw when the accessor does not match the registered type', async () => {
            await expect(service.getBoolean('taxRate')).rejects.toThrow(
                AppHttpException,
            );
        });
    });
});
