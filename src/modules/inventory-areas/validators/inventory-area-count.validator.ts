import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { validateInventoryItemSizeFields } from '../../inventory-items/utils/inventory-item-size-row';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryAreaCountDto } from '../dto/inventory-area-count/inventory-area-count.dto';
import { InventoryAreaItemRowDto } from '../dto/inventory-area-item/inventory-area-item-row.dto';
import {
    InventoryAreaCount,
    InventoryAreaCountEntity,
} from '../entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryArea } from '../entities/inventory-area.entity';

/** Checks on a count row's own fields (typed on the count item). */
const rowHelper = new ValidatorHelper<InventoryAreaItem>();

/** The stored count plus the lookups its tree doesn't cover. */
interface InventoryAreaCountContext extends ValidatorContext<InventoryAreaCount> {
    /** The DTO's area (`id`); `null` when it doesn't exist. */
    readonly area: Pick<InventoryArea, 'id'> | null;
}

/**
 * Validates the full `InventoryAreaCountDto` against the stored count
 * (`ctx.stored`, loaded with its area and count items by
 * `ServiceBase.update`; none on create).
 *
 * Its `inventoryAreaId` must be an existing area (`REFERENCE_NOT_FOUND` on
 * `inventoryArea`); on update it may move to another area.
 *
 * `countedInventoryItems` is the full set (see `InventoryAreaItemRowDto`).
 * Each row is reported at its index:
 * - an `id` on create is `INCONSISTENT_STATE`, an `id` that isn't a current
 *   count item of this count is `INVALID_REFERENCE`;
 * - both or neither of `countedItemSizeId`/`newItemSize` is
 *   `INCONSISTENT_STATE`;
 * - the counted item must exist (`REFERENCE_NOT_FOUND`), a
 *   `countedItemSizeId` must be one of that item's sizes, and `amount` must
 *   be positive;
 * - a `newItemSize` follows the inventory item's size rules
 *   (`validateInventoryItemSizeFields`, its package in the counted item's
 *   business), reported under the row's `newItemSize` entry.
 */
@Injectable()
export class InventoryAreaCountValidator extends ValidatorBase<
    InventoryAreaCountEntity,
    InventoryAreaCountContext
> {
    constructor(
        @InjectRepository(InventoryAreaCount)
        repo: Repository<InventoryAreaCount>,
        requestContextService: RequestContextService,

        @InjectRepository(InventoryArea)
        private readonly inventoryAreaRepo: Repository<InventoryArea>,

        @InjectRepository(InventoryItem)
        private readonly inventoryItemRepo: Repository<InventoryItem>,

        @InjectRepository(InventoryItemPackage)
        private readonly packageRepo: Repository<InventoryItemPackage>,
    ) {
        super(repo, 'InventoryAreaCount', requestContextService);
    }

    /** Adds the DTO's area. */
    protected async loadContext(
        dto: InventoryAreaCountDto,
        base: ValidatorContext<InventoryAreaCount>,
    ): Promise<InventoryAreaCountContext> {
        const area = await this.inventoryAreaRepo.findOne({
            where: { id: dto.inventoryAreaId },
            select: { id: true },
            loadEagerRelations: false,
        });
        return { ...base, area };
    }

    protected async validateRequest(
        dto: InventoryAreaCountDto,
        ctx: InventoryAreaCountContext,
    ): Promise<ValidationErrorMap> {
        const { stored, area } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        if (!area) {
            errorMap.addError(
                'REFERENCE_NOT_FOUND',
                undefined,
                ['inventoryArea'],
                { value: dto.inventoryAreaId },
            );
        }

        const isCreate = !stored;
        const currentIds = new Set(
            (stored?.countedInventoryItems ?? []).map((i) => i.id),
        );
        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of (
            dto.countedInventoryItems ?? []
        ).entries()) {
            const rowErrors = ValidationErrorMap.forRow(
                index,
                row.id ?? undefined,
            );
            if (row.id != null && !currentIds.has(row.id)) {
                rowErrors.addError(
                    isCreate ? 'INCONSISTENT_STATE' : 'INVALID_REFERENCE',
                    undefined,
                    ['id'],
                    { value: row.id },
                );
            }
            await this.validateRow(row, rowErrors);
            if (!rowErrors.isEmpty()) {
                errorMap.addChild('countedInventoryItems', rowErrors);
            }
        }

        return errorMap;
    }

    private async validateRow(
        row: InventoryAreaItemRowDto,
        rowErrors: ValidationErrorMap,
    ): Promise<void> {
        const hasSizeId = row.countedItemSizeId != null;
        const hasNewSize = row.newItemSize != null;
        if (hasSizeId === hasNewSize) {
            rowErrors.addError('INCONSISTENT_STATE', undefined, [
                'countedItemSizeId',
                'newItemSize',
            ]);
        }

        await rowHelper.enforceExists(
            row.countedInventoryItemId,
            this.inventoryItemRepo,
            'countedInventoryItem',
            rowErrors,
        );

        if (hasSizeId) {
            await rowHelper.enforceValidSize(
                row.countedItemSizeId,
                row.countedInventoryItemId,
                this.inventoryItemRepo,
                'sizes',
                'countedItemSize',
                'countedInventoryItem',
                rowErrors,
            );
        }

        if (row.newItemSize) {
            // the new size belongs to the counted item: its package must be
            // in the item's business (only existence when the item is unknown)
            const item = await this.inventoryItemRepo.findOne({
                where: { id: row.countedInventoryItemId },
                select: { id: true, businessId: true },
                loadEagerRelations: false,
            });
            const sizeErrors = new ValidationErrorMap();
            await validateInventoryItemSizeFields({
                row: row.newItemSize,
                businessId: item?.businessId,
                packageRepo: this.packageRepo,
                errors: sizeErrors,
            });
            if (!sizeErrors.isEmpty()) {
                rowErrors.addChild('newItemSize', sizeErrors);
            }
        }

        rowHelper.enforcePositive(row.amount, 'amount', rowErrors);
    }
}
