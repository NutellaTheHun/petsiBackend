import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemDto } from '../dto/inventory-item/create-inventory-item.dto';
import { UpdateInventoryItemDto } from '../dto/inventory-item/update-inventory-item.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import {
    InventoryItem,
    InventoryItemEntity,
} from '../entities/inventory-item.entity';
import {
    inventoryItemSizeKey,
    validateInventoryItemSizeRow,
} from '../utils/inventory-item-size-row';
import { InventoryItemValidatorIdentity } from './identities/inventory-item.validator.identity.interface';

/**
 * An inventory item belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its category and vendor must be in the same business
 * (`helper.enforceSameBusiness`), and so must each size's package (checked by
 * the shared size row validator, which gets the item's business).
 *
 * `sizes` is the full set (see `InventoryItemSizeRowDto`). Each row is
 * reported at its index: an `id` on create is `INCONSISTENT_STATE`, an `id`
 * that isn't a current size of this item is `INVALID_REFERENCE`, and rows
 * colliding on package, unit and measure amount are `DUPLICATE_ITEMS` with
 * their `indexes`. Removing a size that an inventory count references is
 * `IN_USE` on `sizes`, with the size ids.
 */
@Injectable()
export class InventoryItemValidator extends ValidatorBase<
    InventoryItemEntity,
    InventoryItemValidatorIdentity
> {
    constructor(
        @InjectRepository(InventoryItem)
        private readonly repo: Repository<InventoryItem>,

        @InjectRepository(InventoryItemCategory)
        private readonly categoryRepo: Repository<InventoryItemCategory>,

        @InjectRepository(InventoryItemVendor)
        private readonly vendorRepo: Repository<InventoryItemVendor>,

        @InjectRepository(InventoryItemSize)
        private readonly sizeRepo: Repository<InventoryItemSize>,

        @InjectRepository(InventoryItemPackage)
        private readonly packageRepo: Repository<InventoryItemPackage>,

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

        if (identity.sizes !== undefined) {
            await this.validateSizes(identity, businessId, errorMap);
        }

        return errorMap;
    }

    private async validateSizes(
        identity: InventoryItemValidatorIdentity,
        businessId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const rows = identity.sizes ?? [];
        const current = identity.currentSizes ?? [];
        const currentById = new Map(current.map((s) => [s.id, s]));

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const match = row.id != null ? currentById.get(row.id) : undefined;
            if (row.id != null && !match) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    identity.isCreate
                        ? 'INCONSISTENT_STATE'
                        : 'INVALID_REFERENCE',
                    undefined,
                    ['id'],
                    { value: row.id },
                );
                errorMap.addChild('sizes', rowErrors);
            }

            await validateInventoryItemSizeRow({
                field: 'sizes',
                index,
                row,
                current: match,
                businessId,
                packageRepo: this.packageRepo,
                errorMap,
            });
        }

        this.helper.enforceNoDuplicateRows(
            rows,
            inventoryItemSizeKey,
            'sizes',
            errorMap,
        );

        const keptIds = new Set(rows.map((r) => r.id));
        const removedIds = current
            .map((s) => s.id)
            .filter((sizeId) => !keptIds.has(sizeId));
        const inUse = await this.findCountedSizeIds(removedIds);
        if (inUse.length) {
            errorMap.addError('IN_USE', inUse, ['sizes']);
        }
    }

    /**
     * The given size ids that an inventory count item references, in one
     * query. Reads the inventory-areas table by name so this module doesn't
     * register that module's entities.
     */
    private async findCountedSizeIds(sizeIds: number[]): Promise<number[]> {
        if (!sizeIds.length) return [];
        const rows = await this.sizeRepo.manager
            .createQueryBuilder()
            .select('DISTINCT ai."countedItemSizeId"', 'sizeId')
            .from('inventory_area_items', 'ai')
            .where('ai."countedItemSizeId" IN (:...sizeIds)', { sizeIds })
            .getRawMany<{ sizeId: number }>();
        return rows.map((r) => Number(r.sizeId)).sort((a, b) => a - b);
    }

    public async resolveIdentity(
        dto: CreateInventoryItemDto | UpdateInventoryItemDto,
        id: number | string,
    ): Promise<InventoryItemValidatorIdentity> {
        const scope = await this.resolveBusinessScope(dto, id);
        const currentSizes =
            dto.sizes !== undefined && typeof id === 'number'
                ? await this.sizeRepo.find({
                      where: { inventoryItem: { id } },
                      select: { id: true },
                      loadEagerRelations: false,
                  })
                : [];

        return {
            ...scope,
            name: dto.name,
            categoryId: dto.categoryId ?? undefined,
            vendorId: dto.vendorId ?? undefined,
            sizes: dto.sizes,
            currentSizes,
        };
    }
}
