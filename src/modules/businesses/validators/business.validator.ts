import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateBusinessDto } from '../dto/create-business.dto';
import { UpdateBusinessDto } from '../dto/update-business.dto';
import { Business, BusinessEntity } from '../entities/business.entity';
import { BusinessValidatorIdentity } from './identities/business.validator.identity.interface';

@Injectable()
export class BusinessValidator extends ValidatorBase<
    BusinessEntity,
    BusinessValidatorIdentity
> {
    constructor(
        @InjectRepository(Business)
        private readonly repo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Business', requestContextService);
    }

    protected async validateIdentity(
        identity: BusinessValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        if (identity.name) {
            await this.helper.enforceUnique(
                identity.name,
                this.repo,
                'name',
                errorMap,
                id,
            );
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateBusinessDto | UpdateBusinessDto,
        _id: number | string,
    ): Promise<BusinessValidatorIdentity> {
        return { name: dto.name };
    }
}
