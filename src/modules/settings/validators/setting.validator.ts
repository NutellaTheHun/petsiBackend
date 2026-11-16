import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateSettingDto } from '../dto/create-setting.dto';
import { UpdateSettingDto } from '../dto/update-setting.dto';
import { Setting, SettingEntity } from '../entities/setting.entity';
import {
    getRegisteredValueType,
    isRegisteredSettingKey,
} from '../utils/setting-key.registry';
import { matchesSettingValueType } from '../utils/setting-value.util';
import { SettingValidatorIdentity } from './identities/setting.validator.identity.interface';

@Injectable()
export class SettingValidator extends ValidatorBase<
    SettingEntity,
    SettingValidatorIdentity
> {
    constructor(
        @InjectRepository(Setting)
        private readonly repo: Repository<Setting>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Setting', requestContextService);
    }

    protected async validateIdentity(
        identity: SettingValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        // On update, `name` is resolved from the existing row in
        // resolveIdentity (name/businessId are immutable after create). If
        // that lookup found nothing (e.g. a nonexistent update id), leave
        // this validation out and let ServiceBase.update's findOne surface
        // the NotFoundException instead of a misleading validation error.
        if (identity.name === undefined) {
            return errorMap;
        }

        if (!isRegisteredSettingKey(identity.name)) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['name']);
            return errorMap;
        }

        const expectedType = getRegisteredValueType(identity.name)!;
        if (
            identity.value !== undefined &&
            !matchesSettingValueType(expectedType, identity.value)
        ) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['value']);
        }

        if (identity.isCreate && identity.businessId != null) {
            await this.helper.enforceExists(
                identity.businessId,
                this.businessRepo,
                'businessId',
                errorMap,
            );
        }

        // One global default per name, and one override per business and
        // name (mirrors the two partial unique indexes on Setting).
        await this.helper.enforceUnique(
            identity.name,
            this.repo,
            'name',
            errorMap,
            id,
            { businessId: identity.businessId ?? IsNull() },
        );

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateSettingDto | UpdateSettingDto,
        id: number | string,
    ): Promise<SettingValidatorIdentity> {
        if (id === 'root') {
            const createDto = dto as CreateSettingDto;
            return {
                isCreate: true,
                name: createDto.name,
                businessId: createDto.businessId ?? null,
                value: createDto.value,
            };
        }

        const existing = await this.repo.findOne({
            where: { id: id as number },
        });
        return {
            isCreate: false,
            name: existing?.name,
            businessId: existing?.businessId ?? null,
            value: dto.value,
        };
    }
}
