import { TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { SettingDto } from '../dto/setting.dto';
import { Setting } from '../entities/setting.entity';
import { SettingsService } from '../services/settings.service';
import { settingToDto } from '../utils/entity-transformers/setting.dto.transformer';
import { getSettingsTestingModule } from '../utils/settings-testing.module';
import { SettingTestUtil } from '../utils/setting-test.util';
import { SettingValidator } from './setting.validator';

const P = `t${Date.now()}`;

describe('setting validator', () => {
    let validator: SettingValidator;
    let taxRate: Setting;

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule();
        validator = module.get<SettingValidator>(SettingValidator);

        await module.get(SettingsService).ensureGlobalDefaults();
        taxRate = await module.get(SettingTestUtil).getByName('taxRate');
    });

    it("successfully validate update: value matches the key's registered type", async () => {
        const dto = settingToDto(taxRate, { value: 0.11 });
        const errors = await validator.validateDto(dto, taxRate.id, taxRate);
        expect(errors).toBeNull();
    });

    it("fail validate update: value type does not match the key's registered type", async () => {
        const dto = settingToDto(taxRate, { value: 'not-a-number' });
        const errors = await validator.validateDto(dto, taxRate.id, taxRate);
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
        const dto = settingToDto(taxRate, {
            name: 'orderNumberPrefix',
            value: 0.11,
        });
        const errors = await validator.validateDto(dto, taxRate.id, taxRate);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'name',
            ]),
        );
    });

    it('fail validate create: the key already has its row', async () => {
        const dto = plainToInstance(SettingDto, {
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

    it('fail validate create: unregistered setting key', async () => {
        const dto = plainToInstance(SettingDto, {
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
});
