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
import { InventoryItemSizeRowDto } from '../dto/inventory-item-size/inventory-item-size-row.dto';
import { InventoryItemDto } from '../dto/inventory-item/inventory-item.dto';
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

/**
 * Validates the full `InventoryItemDto` against the stored item
 * (`ctx.stored`, loaded with its sizes by `ServiceBase.update`; none on
 * create).
 *
 * An inventory item belongs to one business, permanently
 * (`helper.enforceBusinessScope`: an echoed `businessId` passes, a changed
 * one is `IMMUTABLE_FIELD`), and its name is unique within that business.
 * Its category and vendor must be in the same business
 * (`helper.enforceSameBusiness`), and so must each size's package (checked by
 * the shared size row validator, which gets the item's business).
 *
 * `sizes` is the full set (see `InventoryItemSizeRowDto`). Each row is
 * reported at its index: an `id` on create is `INCONSISTENT_STATE`, an `id`
 * that isn't a stored size of this item is `INVALID_REFERENCE`, and rows
 * colliding on package, unit and measure amount are `DUPLICATE_ITEMS` with
 * their `indexes`. Removing a size that an inventory count references is
 * `IN_USE` on `sizes`, with the size ids.
 */
@Injectable()
export class InventoryItemValidator extends ValidatorBase<InventoryItemEntity> {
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

    protected async validateRequest(
        dto: InventoryItemDto,
        ctx: ValidatorContext<InventoryItem>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            {
                businessId: dto.businessId,
                existingBusinessId: stored?.businessId,
                isCreate: !stored,
            },
            this.businessRepo,
            errorMap,
        );

        // the stored business on update, so a rejected change can't widen
        // the checks below to another business
        const businessId = stored?.businessId ?? dto.businessId;
        if (businessId != null) {
            await this.helper.enforceUnique(
                dto.name,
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
                    id: dto.categoryId,
                },
                {
                    field: 'vendor',
                    repo: this.vendorRepo,
                    id: dto.vendorId,
                },
            ],
            errorMap,
        );

        await this.validateSizes(
            dto.sizes ?? [],
            stored?.sizes,
            businessId,
            errorMap,
        );

        return errorMap;
    }

    /**
     * @param rows the incoming size rows, in the order received
     * @param current the stored item's sizes; `undefined` on create
     */
    private async validateSizes(
        rows: InventoryItemSizeRowDto[],
        current: InventoryItemSize[] | undefined,
        businessId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const isCreate = current === undefined;
        const currentById = new Map((current ?? []).map((s) => [s.id, s]));

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const match = row.id != null ? currentById.get(row.id) : undefined;
            if (row.id != null && !match) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    isCreate ? 'INCONSISTENT_STATE' : 'INVALID_REFERENCE',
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
        const removedIds = [...currentById.keys()].filter(
            (sizeId) => !keptIds.has(sizeId),
        );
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
}
