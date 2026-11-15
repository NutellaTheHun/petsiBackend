import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemDto } from '../dto/inventory-item/create-inventory-item.dto';
import { UpdateInventoryItemDto } from '../dto/inventory-item/update-inventory-item.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import {
    InventoryItem,
    InventoryItemEntity,
} from '../entities/inventory-item.entity';
import { InventoryItemSizeValidatorIdentity } from './identities/inventory-item-size.validator.identity.interface';
import { InventoryItemValidatorIdentity } from './identities/inventory-item.validator.identity.interface';
import { InventoryItemSizeValidator } from './inventory-item-size.validator';

/**
 * An inventory item belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its category and vendor must be in the same business
 * (`helper.enforceSameBusiness`), and so must each size's package (checked by
 * `InventoryItemSizeValidator`, which gets the item's business).
 */
@Injectable()
export class InventoryItemValidator extends ValidatorBase<
    InventoryItemEntity,
    InventoryItemValidatorIdentity
> {
    constructor(
        @InjectRepository(InventoryItem)
        private readonly repo: Repository<InventoryItem>,

        @Inject(forwardRef(() => InventoryItemSizeValidator))
        private readonly itemSizeValidator: InventoryItemSizeValidator,

        @InjectRepository(InventoryItemCategory)
        private readonly categoryRepo: Repository<InventoryItemCategory>,

        @InjectRepository(InventoryItemVendor)
        private readonly vendorRepo: Repository<InventoryItemVendor>,

        @InjectRepository(InventoryItemSize)
        private readonly sizeRepo: Repository<InventoryItemSize>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryItem', requestContextService);
    }

    protected async validateIdentity(
        identity: InventoryItemValidatorIdentity,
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

        await this.helper.enforceSameBusiness(
            businessId,
            [
                {
                    field: 'category',
                    repo: this.categoryRepo,
                    id: identity.categoryId,
                },
                {
                    field: 'vendor',
                    repo: this.vendorRepo,
                    id: identity.vendorId,
                },
            ],
            errorMap,
        );

        if (identity.sizes && identity.sizes?.length) {
            await this.helper.enforceNestedOwnership(
                identity.sizes,
                id,
                this.sizeRepo,
                'inventoryItem',
                'sizes',
                errorMap,
            );

            for (const size of identity.sizes) {
                await this.itemSizeValidator.validateNestedIdentity(
                    'sizes',
                    { ...size, businessId },
                    errorMap,
                );
            }
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateInventoryItemDto | UpdateInventoryItemDto,
        id: number | string,
    ): Promise<InventoryItemValidatorIdentity> {
        const sizeIdentities: InventoryItemSizeValidatorIdentity[] = [];
        if (dto.sizes && dto.sizes.length) {
            for (const size of dto.sizes) {
                const sizeId = 'id' in size ? size.id : size.createId;
                sizeIdentities.push(
                    await this.itemSizeValidator.resolveIdentity(size, sizeId),
                );
            }
        }

        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            categoryId: dto.categoryId ?? undefined,
            vendorId: dto.vendorId ?? undefined,
            sizes: sizeIdentities,
        };
    }
}
