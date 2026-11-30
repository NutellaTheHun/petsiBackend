import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { SettingDto } from '../dto/setting.dto';
import { Setting, SettingValueType } from '../entities/setting.entity';
import { SettingsService } from '../services/settings.service';
import { settingToDto } from '../utils/entity-transformers/setting.dto.transformer';
import { getSettingsTestingModule } from '../utils/settings-testing.module';
import { SettingTestUtil } from '../utils/setting-test.util';
import { SettingValidator } from './setting.validator';

const P = `t${Date.now()}`;

describe('setting validator', () => {
    let testingUtil: SettingTestUtil;
    let testCtx: DatabaseTestContext;

    let validator: SettingValidator;
    let settingRepo: Repository<Setting>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let globalTaxRate: Setting;
    let existingOverride: Setting;

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule();
        testingUtil = module.get<SettingTestUtil>(SettingTestUtil);
        validator = module.get<SettingValidator>(SettingValidator);
        settingRepo = module.get(getRepositoryToken(Setting));
        businessRepo = module.get(getRepositoryToken(Business));

        await module.get(SettingsService).ensureGlobalDefaults();
        globalTaxRate = await testingUtil.getGlobalDefault('taxRate');

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        existingOverride = await testingUtil.seedSetting(
            business.id,
            'orderNumberPrefix',
            SettingValueType.String,
            'A-',
        );
    });

    afterAll(async () => {
        await settingRepo.delete(existingOverride.id);
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('successfully validate create: a business override with no existing override', async () => {
        const dto = plainToInstance(SettingDto, {
            businessId: business.id,
            name: 'taxRate',
            value: 0.1,
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: unregistered setting key', async () => {
        const dto = plainToInstance(SettingDto, {
            businessId: business.id,
            name: `${P}-not-a-real-key`,
            value: 'anything',
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'name',
            ]),
        );
    });

    it('fail validate create: value type does not match the registry', async () => {
        const dto = plainToInstance(SettingDto, {
            businessId: business.id,
            name: 'taxRate',
            value: '12345',
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'value',
            ]),
        );
    });

    it('fail validate create: a global default already exists for this key', async () => {
        const dto = plainToInstance(SettingDto, {
            businessId: null,
            name: 'taxRate',
            value: 0.09,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate create: the business already has an override for this key', async () => {
        const dto = plainToInstance(SettingDto, {
            businessId: business.id,
            name: 'orderNumberPrefix',
            value: 'A2-',
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('allows the same override name for another business', async () => {
        const dto = plainToInstance(SettingDto, {
            businessId: otherBusiness.id,
            name: 'orderNumberPrefix',
            value: 'B-',
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: the business does not exist', async () => {
        const dto = plainToInstance(SettingDto, {
            businessId: 9_999_999,
            name: 'taxRate',
            value: 0.1,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'businessId',
            ]),
        );
    });

    it("successfully validate update: value matches the existing key's registered type", async () => {
        const dto = settingToDto(globalTaxRate, { value: 0.11 });

        const errors = await validator.validateDto(
            dto,
            globalTaxRate.id,
            globalTaxRate,
        );
        expect(errors).toBeNull();
    });

    it("fail validate update: value type does not match the existing key's registered type", async () => {
        const dto = settingToDto(globalTaxRate, { value: 'not-a-number' });

        const errors = await validator.validateDto(
            dto,
            globalTaxRate.id,
            globalTaxRate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'value',
            ]),
        );
    });

    it('fail validate update: a changed name is IMMUTABLE_FIELD', async () => {
        const dto = settingToDto(globalTaxRate, {
            name: 'orderNumberPrefix',
            value: 0.11,
        });

        const errors = await validator.validateDto(
            dto,
            globalTaxRate.id,
            globalTaxRate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'name',
            ]),
        );
    });

    it('fail validate update: moving a global default to a business is IMMUTABLE_FIELD', async () => {
        const dto = settingToDto(globalTaxRate, { businessId: business.id });

        const errors = await validator.validateDto(
            dto,
            globalTaxRate.id,
            globalTaxRate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'businessId',
            ]),
        );
    });
});
