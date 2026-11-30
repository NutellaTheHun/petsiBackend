import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { AppHttpException } from '../../../common/exceptions/app-http-exception';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SettingDto } from '../dto/setting.dto';
import { Setting, SettingValueType } from '../entities/setting.entity';
import { settingToDto } from '../utils/entity-transformers/setting.dto.transformer';
import { SETTING_KEY_REGISTRY } from '../utils/setting-key.registry';
import { deserializeSettingValue } from '../utils/setting-value.util';
import { SettingTestUtil } from '../utils/setting-test.util';
import { getSettingsTestingModule } from '../utils/settings-testing.module';
import { SettingsService } from './settings.service';

class TestableSettingsService extends SettingsService {
    async createEntityForTest(dto: SettingDto, manager: EntityManager) {
        return this.createEntity(dto, manager);
    }
}

const P = `t${Date.now()}`;

/**
 * Global defaults are one per name across the whole database and are kept
 * by `ensureGlobalDefaults`, so this file reads them rather than seeding
 * them, and only seeds business overrides (for its own businesses).
 */
describe('SettingsService', () => {
    let testingUtil: SettingTestUtil;
    let service: TestableSettingsService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let settingRepo: Repository<Setting>;
    let businessRepo: Repository<Business>;
    let requestContext: TestRequestContextService;
    let businessA: Business;
    let businessB: Business;
    let locationA: Location;
    let locationB: Location;

    const setManagerAtAContext = () =>
        requestContext.setContext({
            isOwner: false,
            locations: [{ locationId: locationA.id, roles: ['manager'] }],
        });

    const setOwnerContext = () =>
        requestContext.setContext({ isOwner: true, locations: [] });

    const globalValue = async (name: string) => {
        const row = await testingUtil.getGlobalDefault(name);
        return deserializeSettingValue(row.valueType, row.value);
    };

    const createOverride = async (
        businessId: number,
        name: string,
        value: string | number,
    ) => {
        const row = await service.create(
            plainToInstance(SettingDto, { businessId, name, value }),
        );
        testCtx.addCleanupFunction(async () => {
            await settingRepo.delete(row.id);
        });
        return row;
    };

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule({
            settingsServiceClass: TestableSettingsService,
        });
        testingUtil = module.get<SettingTestUtil>(SettingTestUtil);
        service = module.get<TestableSettingsService>(SettingsService);
        dataSource = module.get(DataSource);
        settingRepo = module.get(getRepositoryToken(Setting));
        businessRepo = module.get(getRepositoryToken(Business));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
        const locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);

        await service.ensureGlobalDefaults();

        businessA = await seedBusiness(businessRepo, P, 'business-a');
        businessB = await seedBusiness(businessRepo, P, 'business-b');
        ({
            locations: [locationA],
        } = await locationTestUtil.seedLocations(P, 1, businessA));
        ({
            locations: [locationB],
        } = await locationTestUtil.seedLocations(`${P}-b`, 1, businessB));
    });

    afterAll(async () => {
        await settingRepo.delete({ businessId: businessA.id });
        await settingRepo.delete({ businessId: businessB.id });
        await businessRepo.manager
            .getRepository(Location)
            .delete([locationA.id, locationB.id]);
        await businessRepo.delete([businessA.id, businessB.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        setOwnerContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('findOne throws NotFoundException for a non-existent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('global defaults', () => {
        it('every registered setting has exactly one global default', async () => {
            const rows = await settingRepo.find({
                where: { businessId: IsNull() },
            });
            for (const name of Object.keys(SETTING_KEY_REGISTRY)) {
                expect(rows.filter((r) => r.name === name)).toHaveLength(1);
            }
        });

        it('ensureGlobalDefaults is idempotent and keeps existing values', async () => {
            const before = await testingUtil.getGlobalDefault('taxRate');
            await service.ensureGlobalDefaults();
            const after = await testingUtil.getGlobalDefault('taxRate');
            expect(after.id).toBe(before.id);
            expect(after.value).toBe(before.value);
        });

        it('rejects a second global default for the same name', async () => {
            try {
                await service.create(
                    plainToInstance(SettingDto, {
                        businessId: null,
                        name: 'taxRate',
                        value: 0.09,
                    }),
                );
                throw new Error('expected ValidationException');
            } catch (e) {
                expect(e).toBeInstanceOf(ValidationException);
                expectValidationErrorPayload(
                    (e as ValidationException).errors,
                    [],
                    createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                        'name',
                    ]),
                );
            }
        });

        it('the database also rejects a second global default for the same name', async () => {
            await expect(
                testingUtil.seedSetting(
                    null,
                    'taxRate',
                    SettingValueType.Number,
                    0.09,
                ),
            ).rejects.toThrow();
        });

        it('a global default cannot be removed', async () => {
            const row = await testingUtil.getGlobalDefault('orderNumberPrefix');
            await expect(service.remove(row.id)).rejects.toThrow(
                AppHttpException,
            );
            expect(
                await settingRepo.findOne({ where: { id: row.id } }),
            ).not.toBeNull();
        });
    });

    describe('business override lifecycle', () => {
        let override: Setting;

        it('createEntity stamps businessId, valueType, and the serialized value', async () => {
            const dto = plainToInstance(SettingDto, {
                businessId: businessA.id,
                name: 'taxRate',
                value: 0.08,
            });
            await dataSource.transaction(async (manager) => {
                override = await service.createEntityForTest(dto, manager);
            });
            expect(override.id).toBeDefined();
            expect(override.businessId).toBe(businessA.id);
            expect(override.valueType).toBe(SettingValueType.Number);
            expect(override.value).toBe('0.08');
        });

        it("update re-serializes the incoming value against the entity's valueType and returns the next version", async () => {
            expect(override.version).toBe(1);
            const updated = await service.update(
                override.id,
                settingToDto(override, { value: 0.0925 }),
            );
            expect(updated.version).toBe(2);
            const reloaded = await settingRepo.findOneOrFail({
                where: { id: override.id },
            });
            expect(reloaded.value).toBe('0.0925');
            expect(reloaded.version).toBe(2);
            override = reloaded;
        });

        it('a stale version is VERSION_CONFLICT and leaves the override untouched', async () => {
            await expect(
                service.update(
                    override.id,
                    settingToDto(override, { value: 0.5, version: 1 }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await settingRepo.findOneOrFail({
                where: { id: override.id },
            });
            expect(after.value).toBe('0.0925');
            expect(after.version).toBe(2);
        });

        it('a changed businessId on update is IMMUTABLE_FIELD', async () => {
            try {
                await service.update(
                    override.id,
                    settingToDto(override, { businessId: businessB.id }),
                );
                throw new Error('expected ValidationException');
            } catch (e) {
                expect(e).toBeInstanceOf(ValidationException);
                expectValidationErrorPayload(
                    (e as ValidationException).errors,
                    [],
                    createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                        'businessId',
                    ]),
                );
            }
        });

        it('should remove the business override', async () => {
            await service.remove(override.id);
            await expect(service.findOne(override.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    describe('business override uniqueness', () => {
        it('rejects a second override for the same business and name', async () => {
            await createOverride(businessA.id, 'orderNumberPrefix', 'A-');
            try {
                await service.create(
                    plainToInstance(SettingDto, {
                        businessId: businessA.id,
                        name: 'orderNumberPrefix',
                        value: 'A2-',
                    }),
                );
                throw new Error('expected ValidationException');
            } catch (e) {
                expect(e).toBeInstanceOf(ValidationException);
                expectValidationErrorPayload(
                    (e as ValidationException).errors,
                    [],
                    createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                        'name',
                    ]),
                );
            }
        });

        it('the database also rejects a second override for the same business and name', async () => {
            await createOverride(businessA.id, 'orderNumberPrefix', 'A-');
            await expect(
                testingUtil.seedSetting(
                    businessA.id,
                    'orderNumberPrefix',
                    SettingValueType.String,
                    'A2-',
                ),
            ).rejects.toThrow();
        });

        it('accepts an override of the same name for another business', async () => {
            await createOverride(businessA.id, 'orderNumberPrefix', 'A-');
            const other = await createOverride(
                businessB.id,
                'orderNumberPrefix',
                'B-',
            );
            expect(other.businessId).toBe(businessB.id);
        });

        it('rejects an override for a business that does not exist', async () => {
            await expect(
                service.create(
                    plainToInstance(SettingDto, {
                        businessId: 9_999_999,
                        name: 'orderNumberPrefix',
                        value: 'X-',
                    }),
                ),
            ).rejects.toThrow(ValidationException);
        });
    });

    describe('update', () => {
        let setting: Setting;

        beforeAll(async () => {
            setOwnerContext();
            setting = await testingUtil.seedSetting(
                businessB.id,
                'defaultTimezone',
                SettingValueType.String,
                'UTC',
            );
        });

        afterAll(async () => {
            await settingRepo.delete(setting.id);
        });

        it('writes the new value from the full DTO', async () => {
            await service.update(
                setting.id,
                settingToDto(setting, { value: 'America/Chicago' }),
            );
            const row = await settingRepo.findOneOrFail({
                where: { id: setting.id },
            });
            expect(row.value).toBe('America/Chicago');
        });
    });

    describe('registry validation propagates as ValidationException', () => {
        it('create rejects an unregistered setting key', async () => {
            await expect(
                service.create(
                    plainToInstance(SettingDto, {
                        businessId: businessA.id,
                        name: `${P}-bogus`,
                        value: 'x',
                    }),
                ),
            ).rejects.toThrow(ValidationException);
        });

        it('create rejects a value of the wrong type for a registered key', async () => {
            await expect(
                service.create(
                    plainToInstance(SettingDto, {
                        businessId: businessA.id,
                        name: 'taxRate',
                        value: 'not-a-number',
                    }),
                ),
            ).rejects.toThrow(ValidationException);
        });
    });

    describe('typed accessor resolution', () => {
        let override: Setting;

        beforeAll(async () => {
            override = await testingUtil.seedSetting(
                businessA.id,
                'taxRate',
                SettingValueType.Number,
                0.0123,
            );
        });

        afterAll(async () => {
            await settingRepo.delete(override.id);
        });

        it('resolves the global default for a location whose business has no override', async () => {
            const value = await service.getNumber('taxRate', locationB.id);
            expect(value).toBe(await globalValue('taxRate'));
        });

        it('prefers the business override for a location of that business', async () => {
            const value = await service.getNumber('taxRate', locationA.id);
            expect(value).toBe(0.0123);
        });

        it('resolves the global default when no locationId is supplied', async () => {
            const value = await service.getNumber('taxRate');
            expect(value).toBe(await globalValue('taxRate'));
        });

        it('throws NotFoundException for a location that does not exist', async () => {
            await expect(
                service.getNumber('taxRate', 9_999_999),
            ).rejects.toThrow(NotFoundException);
        });

        it('throws for an unregistered key', async () => {
            await expect(service.getString(`${P}-bogus`)).rejects.toThrow();
        });

        it('throws when called with an accessor that does not match the registered type', async () => {
            await expect(service.getBoolean('taxRate')).rejects.toThrow();
        });
    });

    describe('getEffectiveSettings', () => {
        let tzOverrideAtA: Setting;

        beforeAll(async () => {
            tzOverrideAtA = await testingUtil.seedSetting(
                businessA.id,
                'defaultTimezone',
                SettingValueType.String,
                `${P}/Zone`,
            );
        });

        afterAll(async () => {
            await settingRepo.delete(tzOverrideAtA.id);
        });

        beforeEach(() => {
            setManagerAtAContext();
        });

        it('returns every registered setting, keyed by location', async () => {
            const result = await service.getEffectiveSettings(locationA.id);
            expect(result.map((r) => r.name).sort()).toEqual(
                Object.keys(SETTING_KEY_REGISTRY).sort(),
            );
        });

        it('falls back to the global default where the business has no override', async () => {
            const result = await service.getEffectiveSettings(locationA.id);
            const prefix = result.find((r) => r.name === 'orderNumberPrefix');
            expect(prefix?.value).toBe(await globalValue('orderNumberPrefix'));
            expect(prefix?.isOverridden).toBe(false);
        });

        it("applies the location's business override on top of the global default", async () => {
            const result = await service.getEffectiveSettings(locationA.id);
            const tz = result.find((r) => r.name === 'defaultTimezone');
            expect(tz?.value).toBe(`${P}/Zone`);
            expect(tz?.isOverridden).toBe(true);
        });

        it('throws ForbiddenException for a location the caller is not authorized for', async () => {
            await expect(
                service.getEffectiveSettings(locationB.id),
            ).rejects.toThrow(ForbiddenException);
        });

        it('an owner reads the global defaults with no locationId, and any location', async () => {
            setOwnerContext();
            const global = await service.getEffectiveSettings();
            const tz = global.find((r) => r.name === 'defaultTimezone');
            expect(tz?.value).toBe(await globalValue('defaultTimezone'));
            expect(tz?.isOverridden).toBe(false);

            const atB = await service.getEffectiveSettings(locationB.id);
            const tzAtB = atB.find((r) => r.name === 'defaultTimezone');
            expect(tzAtB?.value).toBe(await globalValue('defaultTimezone'));
            expect(tzAtB?.isOverridden).toBe(false);
        });
    });
});
