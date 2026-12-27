import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SettingDto } from '../dto/setting.dto';
import { Setting, SettingEntity } from '../entities/setting.entity';
import {
    getRegisteredValueType,
    isRegisteredSettingKey,
} from '../utils/setting-key.registry';
import { matchesSettingValueType } from '../utils/setting-value.util';

/**
 * Validates the full `SettingDto` against the stored row (`ctx.stored`).
 * `name` is immutable: an echoed value passes and a changed one is
 * `IMMUTABLE_FIELD`, and the other rules run against the stored name. The
 * value must match the key's registered type, and the name is unique.
 */
@Injectable()
export class SettingValidator extends ValidatorBase<SettingEntity> {
    constructor(
        @InjectRepository(Setting)
        private readonly repo: Repository<Setting>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Setting', requestContextService);
    }

    protected async validateRequest(
        dto: SettingDto,
        ctx: ValidatorContext<Setting>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        if (stored && stored.name !== dto.name) {
            errorMap.addError('IMMUTABLE_FIELD', undefined, ['name']);
        }

        const name = stored?.name ?? dto.name;

        if (!isRegisteredSettingKey(name)) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['name']);
            return errorMap;
        }

        const expectedType = getRegisteredValueType(name)!;
        if (!matchesSettingValueType(expectedType, dto.value)) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['value']);
        }

        await this.helper.enforceUnique(name, this.repo, 'name', errorMap, id);

        return errorMap;
    }
}
