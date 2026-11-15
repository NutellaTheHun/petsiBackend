import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemCategoryDto } from '../dto/inventory-item-category/create-inventory-item-category.dto';
import { UpdateInventoryItemCategoryDto } from '../dto/inventory-item-category/update-inventory-item-category.dto';
import {
    InventoryItemCategory,
    InventoryItemCategoryEntity,
} from '../entities/inventory-item-category.entity';
import { InventoryItemCategoryValidatorIdentity } from './identities/inventory-item-category.validator.identity.interface';

/**
 * A category belongs to one business, permanently (`helper.enforceBusinessScope`),
 * and its name is unique within that business.
 */
@Injectable()
export class InventoryItemCategoryValidator extends ValidatorBase<
    InventoryItemCategoryEntity,
    InventoryItemCategoryValidatorIdentity
> {
    constructor(
        @InjectRepository(InventoryItemCategory)
        private readonly repo: Repository<InventoryItemCategory>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryItemCategory', requestContextService);
    }

    protected async validateIdentity(
        identity: InventoryItemCategoryValidatorIdentity,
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
        dto: CreateInventoryItemCategoryDto | UpdateInventoryItemCategoryDto,
        id: number | string,
    ): Promise<InventoryItemCategoryValidatorIdentity> {
        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
        };
    }
}
