import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemPackageDto } from '../dto/inventory-item-package/create-inventory-item-package.dto';
import { UpdateInventoryItemPackageDto } from '../dto/inventory-item-package/update-inventory-item-package.dto';
import {
    InventoryItemPackage,
    InventoryItemPackageEntity,
} from '../entities/inventory-item-package.entity';
import { InventoryItemPackageValidatorIdentity } from './identities/inventory-item-package.validator.identity.interface';

/**
 * A package belongs to one business, permanently (`helper.enforceBusinessScope`),
 * and its name is unique within that business.
 */
@Injectable()
export class InventoryItemPackageValidator extends ValidatorBase<
    InventoryItemPackageEntity,
    InventoryItemPackageValidatorIdentity
> {
    constructor(
        @InjectRepository(InventoryItemPackage)
        private readonly repo: Repository<InventoryItemPackage>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryItemPackage', requestContextService);
    }

    protected async validateIdentity(
        identity: InventoryItemPackageValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            identity,
            this.businessRepo,
            errorMap,
        );

        const businessId = identity.existingBusinessId ?? identity.businessId;
        if (identity.name && businessId != null) {
            await this.helper.enforceUnique(
                identity.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId },
            );
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateInventoryItemPackageDto | UpdateInventoryItemPackageDto,
        id: number | string,
    ): Promise<InventoryItemPackageValidatorIdentity> {
        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
        };
    }
}
