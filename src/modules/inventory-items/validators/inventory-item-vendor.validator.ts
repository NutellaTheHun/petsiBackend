import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemVendorDto } from '../dto/inventory-item-vendor/create-inventory-item-vendor.dto';
import { UpdateInventoryItemVendorDto } from '../dto/inventory-item-vendor/update-inventory-item-vendor.dto';
import {
    InventoryItemVendor,
    InventoryItemVendorEntity,
} from '../entities/inventory-item-vendor.entity';
import { InventoryItemVendorValidatorIdentity } from './identities/inventory-item-vendor.validator.identity.interface';

/**
 * A vendor belongs to one business, permanently (`helper.enforceBusinessScope`),
 * and its name is unique within that business.
 */
@Injectable()
export class InventoryItemVendorValidator extends ValidatorBase<
    InventoryItemVendorEntity,
    InventoryItemVendorValidatorIdentity
> {
    constructor(
        @InjectRepository(InventoryItemVendor)
        private readonly repo: Repository<InventoryItemVendor>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryItemVendor', requestContextService);
    }

    protected async validateIdentity(
        identity: InventoryItemVendorValidatorIdentity,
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
        dto: CreateInventoryItemVendorDto | UpdateInventoryItemVendorDto,
        id: number | string,
    ): Promise<InventoryItemVendorValidatorIdentity> {
        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
        };
    }
}
