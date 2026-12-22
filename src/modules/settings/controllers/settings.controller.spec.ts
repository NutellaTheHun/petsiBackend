import { TestingModule } from '@nestjs/testing';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { SettingsService } from '../services/settings.service';
import { settingToDto } from '../utils/entity-transformers/setting.dto.transformer';
import { SettingTestUtil } from '../utils/setting-test.util';
import { getSettingsTestingModule } from '../utils/settings-testing.module';
import { SettingsController } from './settings.controller';

describe('settings controller', () => {
    let controller: SettingsController;
    let testingUtil: SettingTestUtil;

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule();
        controller = module.get<SettingsController>(SettingsController);
        testingUtil = module.get(SettingTestUtil);
        await module.get(SettingsService).ensureGlobalDefaults();
    });

    it('update throws ValidationException when the value has the wrong type', async () => {
        const row = await testingUtil.getByName('taxRate');
        try {
            await controller.update(
                row.id,
                settingToDto(row, { value: 'not-a-number' }),
            );
            throw new Error('expected ValidationException');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidationException);
            const err = e as ValidationException;
            expectValidationErrorSize(err.errors, 1);
            expectValidationErrorPayload(
                err.errors,
                [],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'value',
                ]),
            );
        }
    });
});
