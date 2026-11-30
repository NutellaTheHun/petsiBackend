import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { LabelTypeDto } from '../dto/label-type/label-type.dto';
import { LabelType, LabelTypeEntity } from '../entities/label-type.entity';

/**
 * Validates the full `LabelTypeDto` against the stored label type
 * (`ctx.stored`; none on create).
 *
 * A label type belongs to one business, permanently
 * (`helper.enforceBusinessScope`: an echoed `businessId` passes, a changed
 * one is `IMMUTABLE_FIELD`), its name is unique within that business, and
 * its `length` and `width` are positive (`OUT_OF_RANGE`).
 */
@Injectable()
export class LabelTypeValidator extends ValidatorBase<LabelTypeEntity> {
    constructor(
        @InjectRepository(LabelType)
        private readonly repo: Repository<LabelType>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'LabelType', requestContextService);
    }

    protected async validateRequest(
        dto: LabelTypeDto,
        ctx: ValidatorContext<LabelType>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            {
                businessId: dto.businessId,
                existingBusinessId: stored?.businessId,
                isCreate: !stored,
            },
            this.businessRepo,
            errorMap,
        );

        const businessId = stored?.businessId ?? dto.businessId;
        if (businessId != null) {
            await this.helper.enforceUnique(
                dto.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId },
            );
        }

        this.helper.enforcePositive(dto.length, 'length', errorMap);
        this.helper.enforcePositive(dto.width, 'width', errorMap);
        return errorMap;
    }
}
