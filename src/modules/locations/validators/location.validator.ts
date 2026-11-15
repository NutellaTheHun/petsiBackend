import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateLocationDto } from '../dto/create-location.dto';
import { UpdateLocationDto } from '../dto/update-location.dto';
import { Location, LocationEntity } from '../entities/location.entity';
import { LocationValidatorIdentity } from './identities/location.validator.identity.interface';

/**
 * A location belongs to one business, permanently. On create `businessId` is
 * required (`MISSING_PROPERTY`) and must exist (`REFERENCE_NOT_FOUND`). The
 * update DTO doesn't declare it, so over HTTP the pipe rejects it first
 * (`INVALID_REQUEST`); a service-level caller that sends a different one gets
 * `IMMUTABLE_FIELD`.
 */
@Injectable()
export class LocationValidator extends ValidatorBase<
    LocationEntity,
    LocationValidatorIdentity
> {
    constructor(
        @InjectRepository(Location)
        private readonly repo: Repository<Location>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,

        requestContextService: RequestContextService,
    ) {
        super(repo, 'Location', requestContextService);
    }

    protected async validateIdentity(
        identity: LocationValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        if (identity.isCreate) {
            if (identity.businessId == null) {
                errorMap.addError('MISSING_PROPERTY', undefined, [
                    'businessId',
                ]);
            } else {
                await this.helper.enforceExists(
                    identity.businessId,
                    this.businessRepo,
                    'businessId',
                    errorMap,
                );
            }
        } else {
            this.helper.enforceUnchanged(
                identity.existingBusinessId,
                identity.businessId,
                'businessId',
                errorMap,
            );
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateLocationDto | UpdateLocationDto,
        id: number | string,
    ): Promise<LocationValidatorIdentity> {
        const isCreate = typeof id !== 'number';
        return {
            name: dto.name,
            address: dto.address,
            phoneNumber: dto.phoneNumber,
            email: dto.email,
            businessId: 'businessId' in dto ? dto.businessId : undefined,
            existingBusinessId: isCreate
                ? undefined
                : (
                      await this.repo.findOne({
                          where: { id },
                          select: { id: true, businessId: true },
                      })
                  )?.businessId,
            isCreate,
        };
    }
}
