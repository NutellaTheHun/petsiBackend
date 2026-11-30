import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { BusinessDto } from '../dto/business.dto';
import { Business, BusinessEntity } from '../entities/business.entity';

/**
 * Validates the full `BusinessDto` against the stored business
 * (`ctx.stored`; none on create). One rule: the name is unique.
 */
@Injectable()
export class BusinessValidator extends ValidatorBase<BusinessEntity> {
    constructor(
        @InjectRepository(Business)
        private readonly repo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Business', requestContextService);
    }

    protected async validateRequest(
        dto: BusinessDto,
        ctx: ValidatorContext<Business>,
    ): Promise<ValidationErrorMap> {
        const id = ctx.stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceUnique(
            dto.name,
            this.repo,
            'name',
            errorMap,
            id,
        );

        return errorMap;
    }
}
