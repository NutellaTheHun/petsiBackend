import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorIdentityBaseInterface } from '../../../common/base/validator-identity.base.interface';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { validateInventoryItemSizeFields } from '../../inventory-items/utils/inventory-item-size-row';
import { Location } from '../../locations/entities/location.entity';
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
const rowHelper = new ValidatorHelper<
    InventoryAreaItem,
    ValidatorIdentityBaseInterface
>();

/** The stored count plus the lookups its tree doesn't cover. */
interface InventoryAreaCountContext extends ValidatorContext<InventoryAreaCount> {
    /** The DTO's area (`id`, `locationId`); `null` when it doesn't exist. */
    readonly area: Pick<InventoryArea, 'id' | 'locationId'> | null;
    /**
     * Business of the count's location (the stored location on update, the
     * DTO's on create). Undefined when the location doesn't resolve.
     */
    readonly businessId?: number;
}

/**
 * Validates the full `InventoryAreaCountDto` against the stored count
 * (`ctx.stored`, loaded with its area and count items by
 * `ServiceBase.update`; none on create).
 *
 * A count's location never changes (an echoed `locationId` passes, a changed
 * one is `IMMUTABLE_FIELD`). Its `inventoryAreaId` must be an area of that
 * location (`REFERENCE_NOT_FOUND` on `inventoryArea` when missing or at
 * another location); on update it may move to another area of the same
 * location.
 *
 * `countedInventoryItems` is the full set (see `InventoryAreaItemRowDto`).
 * Each row is reported at its index:
 * - an `id` on create is `INCONSISTENT_STATE`, an `id` that isn't a current
 *   count item of this count is `INVALID_REFERENCE`;
 * - both or neither of `countedItemSizeId`/`newItemSize` is
 *   `INCONSISTENT_STATE`;
 * - the counted item must be in the business of the count's location
 *   (`REFERENCE_NOT_FOUND`), a `countedItemSizeId` must be one of that item's
 *   sizes, and `amount` must be positive;
 * - a `newItemSize` follows the inventory item's size rules
 *   (`validateInventoryItemSizeFields`), reported under the row's
 *   `newItemSize` entry.
 */
@Injectable()
export class InventoryAreaCountValidator extends ValidatorBase<
    InventoryAreaCountEntity,
    ValidatorIdentityBaseInterface,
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

        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,
    ) {
        super(repo, 'InventoryAreaCount', requestContextService);
    }

    /** Adds the DTO's area and the business of the count's location. */
    protected async loadContext(
        dto: InventoryAreaCountDto,
        base: ValidatorContext<InventoryAreaCount>,
    ): Promise<InventoryAreaCountContext> {
        const area = await this.inventoryAreaRepo.findOne({
            where: { id: dto.inventoryAreaId },
            select: { id: true, locationId: true },
            loadEagerRelations: false,
        });
        const locationId = base.stored?.locationId ?? dto.locationId;
        const location =
            locationId != null
                ? await this.locationRepo.findOne({
                      where: { id: locationId },
                      select: { id: true, businessId: true },
                      loadEagerRelations: false,
                  })
                : null;
        return { ...base, area, businessId: location?.businessId };
    }

    protected async validateRequest(
        dto: InventoryAreaCountDto,
        ctx: InventoryAreaCountContext,
    ): Promise<ValidationErrorMap> {
        const { stored, area, businessId } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        this.helper.enforceUnchanged(
            stored?.locationId,
            dto.locationId,
            'locationId',
            errorMap,
        );

        // the stored location on update, so a rejected location change
        // can't let the area follow it
        const locationId = stored?.locationId ?? dto.locationId;
        if (!area || area.locationId !== locationId) {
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
            await this.validateRow(row, businessId, rowErrors);
            if (!rowErrors.isEmpty()) {
                errorMap.addChild('countedInventoryItems', rowErrors);
            }
        }

        return errorMap;
    }

    private async validateRow(
        row: InventoryAreaItemRowDto,
        businessId: number | undefined,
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

        // The counted item must be in the business of the count's location.
        // With no known business, only existence is checked.
        if (businessId != null) {
            await rowHelper.enforceSameBusiness(
                businessId,
                [
                    {
                        field: 'countedInventoryItem',
                        repo: this.inventoryItemRepo,
                        id: row.countedInventoryItemId,
                    },
                ],
                rowErrors,
            );
        } else {
            await rowHelper.enforceExists(
                row.countedInventoryItemId,
                this.inventoryItemRepo,
                'countedInventoryItem',
                rowErrors,
            );
        }

        if (hasSizeId) {
            await rowHelper.enforceValidSize(
                row.countedItemSizeId,
                row.countedInventoryItemId,
                this.inventoryItemRepo,
                'sizes',
                'countedItemSize',
                rowErrors,
            );
        }

        if (row.newItemSize) {
            const sizeErrors = new ValidationErrorMap();
            await validateInventoryItemSizeFields({
                row: row.newItemSize,
                businessId,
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
