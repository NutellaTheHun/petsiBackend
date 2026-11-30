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
import { LocationDto } from '../dto/location.dto';
import { Location, LocationEntity } from '../entities/location.entity';

/**
 * Validates the full `LocationDto` against the stored location
 * (`ctx.stored`; none on create). A location belongs to one business,
 * permanently: on create `businessId` must exist (`REFERENCE_NOT_FOUND`), and
 * on update an echoed one passes and a changed one is `IMMUTABLE_FIELD`.
 */
@Injectable()
export class LocationValidator extends ValidatorBase<LocationEntity> {
    constructor(
        @InjectRepository(Location)
        repo: Repository<Location>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,

        requestContextService: RequestContextService,
    ) {
        super(repo, 'Location', requestContextService);
    }

    protected async validateRequest(
        dto: LocationDto,
        ctx: ValidatorContext<Location>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const errorMap = new ValidationErrorMap(stored?.id ?? 'root');

        if (stored) {
            this.helper.enforceUnchanged(
                stored.businessId,
                dto.businessId,
                'businessId',
                errorMap,
            );
        } else {
            await this.helper.enforceExists(
                dto.businessId,
                this.businessRepo,
                'businessId',
                errorMap,
            );
        }

        return errorMap;
    }
}
