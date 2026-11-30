import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SettingDto } from '../dto/setting.dto';
import { Setting, SettingEntity } from '../entities/setting.entity';
import {
    getRegisteredValueType,
    isRegisteredSettingKey,
} from '../utils/setting-key.registry';
import { matchesSettingValueType } from '../utils/setting-value.util';

/**
 * Validates the full `SettingDto` against the stored row (`ctx.stored`; none
 * on create). `name` and `businessId` are immutable: on update an echoed
 * value passes and a changed one is `IMMUTABLE_FIELD`, and the other rules
 * run against the stored values. On create a non-null `businessId` must
 * exist. The value must match the key's registered type, and the name is
 * unique per business (or among the global defaults).
 */
@Injectable()
export class SettingValidator extends ValidatorBase<SettingEntity> {
    constructor(
        @InjectRepository(Setting)
        private readonly repo: Repository<Setting>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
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

        // `enforceUnchanged` skips nulls, but `null` (the global default) is
        // a real value of `businessId`, so both are compared directly.
        if (stored && stored.businessId !== dto.businessId) {
            errorMap.addError('IMMUTABLE_FIELD', undefined, ['businessId']);
        }
        if (stored && stored.name !== dto.name) {
            errorMap.addError('IMMUTABLE_FIELD', undefined, ['name']);
        }

        const name = stored?.name ?? dto.name;
        const businessId = stored ? stored.businessId : dto.businessId;

        if (!isRegisteredSettingKey(name)) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['name']);
            return errorMap;
        }

        const expectedType = getRegisteredValueType(name)!;
        if (!matchesSettingValueType(expectedType, dto.value)) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['value']);
        }

        if (!stored && businessId != null) {
            await this.helper.enforceExists(
                businessId,
                this.businessRepo,
                'businessId',
                errorMap,
            );
        }

        // One global default per name, and one override per business and
        // name (mirrors the two partial unique indexes on Setting).
        await this.helper.enforceUnique(name, this.repo, 'name', errorMap, id, {
            businessId: businessId ?? IsNull(),
        });

        return errorMap;
    }
}
