import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItemDynamicPropertyValue } from '../../menu-items/entities/menu-item-dynamic-property-value.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { DynamicPropertyConfigDto } from '../dto/dynamic-property-config/dynamic-property-config.dto';
import {
    DynamicPropertyConfig,
    DynamicPropertyConfigEntity,
    ValueType,
} from '../entities/dynamic-property-config.entity';

/**
 * Validates the full `DynamicPropertyConfigDto` against the stored config
 * (`ctx.stored`, with both categories loaded; none on create). The property
 * name is unique per holder type, a reference value needs a
 * `valueEntityType`, and once any value row uses the config its structural
 * fields can't change (`IMMUTABLE_FIELD` per changed field).
 */
@Injectable()
export class DynamicPropertyConfigValidator extends ValidatorBase<DynamicPropertyConfigEntity> {
    constructor(
        @InjectRepository(DynamicPropertyConfig)
        private readonly repo: Repository<DynamicPropertyConfig>,
        @InjectRepository(MenuItemDynamicPropertyValue)
        private readonly dynPropValueRepo: Repository<MenuItemDynamicPropertyValue>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'DynamicPropertyConfig', requestContextService);
    }

    protected async validateRequest(
        dto: DynamicPropertyConfigDto,
        ctx: ValidatorContext<DynamicPropertyConfig>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const errorMap = new ValidationErrorMap(stored?.id ?? 'root');

        const existing = await this.repo.findOne({
            where: {
                holderEntityType: dto.holderEntityType,
                propertyName: dto.propertyName,
            },
        });
        if (existing && existing.id !== stored?.id) {
            errorMap.addError('ALREADY_EXISTS', undefined, ['propertyName']);
        }

        if (
            dto.valueType === ValueType.EntityReference &&
            dto.valueEntityType == null
        ) {
            errorMap.addError('MISSING_PROPERTY', undefined, [
                'valueEntityType',
            ]);
        }

        if (stored) {
            const changedFields = (
                [
                    [
                        'holderEntityType',
                        stored.holderEntityType,
                        dto.holderEntityType,
                    ],
                    [
                        'holderCategoryId',
                        stored.holderCategory?.id ?? null,
                        dto.holderCategoryId,
                    ],
                    ['valueType', stored.valueType, dto.valueType],
                    [
                        'valueEntityType',
                        stored.valueEntityType,
                        dto.valueEntityType,
                    ],
                    [
                        'valueEntityCategoryId',
                        stored.valueEntityCategory?.id ?? null,
                        dto.valueEntityCategoryId,
                    ],
                ] as const
            )
                .filter(([, before, after]) => before !== after)
                .map(([field]) => field);

            if (changedFields.length > 0) {
                const hasValues = await this.dynPropValueRepo.exists({
                    where: { config: { id: stored.id } },
                });
                if (hasValues) {
                    for (const field of changedFields) {
                        errorMap.addError('IMMUTABLE_FIELD', undefined, [
                            field,
                        ]);
                    }
                }
            }
        }

        return errorMap;
    }
}
