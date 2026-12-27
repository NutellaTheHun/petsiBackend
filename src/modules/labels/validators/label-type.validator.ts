import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { LabelTypeDto } from '../dto/label-type/label-type.dto';
import { LabelType, LabelTypeEntity } from '../entities/label-type.entity';

/**
 * Validates the full `LabelTypeDto` against the stored label type
 * (`ctx.stored`; none on create).
 *
 * A label type's name is unique across the table (`ALREADY_EXISTS`), and
 * its `length` and `width` are positive (`OUT_OF_RANGE`).
 */
@Injectable()
export class LabelTypeValidator extends ValidatorBase<LabelTypeEntity> {
    constructor(
        @InjectRepository(LabelType)
        private readonly repo: Repository<LabelType>,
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

        await this.helper.enforceUnique(
            dto.name,
            this.repo,
            'name',
            errorMap,
            id,
        );

        this.helper.enforcePositive(dto.length, 'length', errorMap);
        this.helper.enforcePositive(dto.width, 'width', errorMap);
        return errorMap;
    }
}
