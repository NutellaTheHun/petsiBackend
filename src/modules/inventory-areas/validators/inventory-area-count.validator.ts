import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorIdentityBaseInterface } from '../../../common/base/validator-identity.base.interface';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { validateInventoryItemSizeFields } from '../../inventory-items/utils/inventory-item-size-row';
import { Location } from '../../locations/entities/location.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryAreaCountDto } from '../dto/inventory-area-count/create-inventory-area-count.dto';
import { UpdateInventoryAreaCountDto } from '../dto/inventory-area-count/update-inventory-area-count.dto';
import { InventoryAreaItemRowDto } from '../dto/inventory-area-item/inventory-area-item-row.dto';
import {
    InventoryAreaCount,
    InventoryAreaCountEntity,
} from '../entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { InventoryAreaCountValidatorIdentity } from './identities/inventory-area-count.validator.identity.interface';

/** Checks on a count row's own fields (typed on the count item). */
const rowHelper = new ValidatorHelper<
    InventoryAreaItem,
    ValidatorIdentityBaseInterface
>();

/**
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
    InventoryAreaCountValidatorIdentity
> {
    constructor(
        @InjectRepository(InventoryAreaCount)
        private readonly repo: Repository<InventoryAreaCount>,
        requestContextService: RequestContextService,

        @InjectRepository(InventoryArea)
        private readonly inventoryAreaRepo: Repository<InventoryArea>,

        @InjectRepository(InventoryAreaItem)
        private readonly areaItemRepo: Repository<InventoryAreaItem>,

        @InjectRepository(InventoryItem)
        private readonly inventoryItemRepo: Repository<InventoryItem>,

        @InjectRepository(InventoryItemPackage)
        private readonly packageRepo: Repository<InventoryItemPackage>,

        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,
    ) {
        super(repo, 'InventoryAreaCount', requestContextService);
    }

    protected async validateIdentity(
        identity: InventoryAreaCountValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        if (identity.inventoryAreaId !== undefined) {
            await this.helper.enforceExists(
                identity.inventoryAreaId,
                this.inventoryAreaRepo,
                'inventoryArea',
                errorMap,
            );
        }

        const rows = identity.countedInventoryItems ?? [];
        const currentIds = new Set(identity.currentItemIds);
        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const owned = row.id != null && currentIds.has(row.id);
            const rowErrors = ValidationErrorMap.forRow(
                index,
                row.id ?? undefined,
            );
            if (row.id != null && !owned) {
                rowErrors.addError(
                    identity.isCreate
                        ? 'INCONSISTENT_STATE'
                        : 'INVALID_REFERENCE',
                    undefined,
                    ['id'],
                    { value: row.id },
                );
            }
            await this.validateRow(row, identity.businessId, rowErrors);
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

    /**
     * The business of the count's location: the DTO area's location (the
     * area, and with it the location, may change on update), falling back
     * to the stored count's location. Undefined when neither resolves.
     */
    private async resolveBusinessId(
        inventoryAreaId: number | undefined,
        id: number | string,
    ): Promise<number | undefined> {
        let locationId: number | undefined;
        if (inventoryAreaId !== undefined) {
            locationId = (
                await this.inventoryAreaRepo.findOne({
                    where: { id: inventoryAreaId },
                    select: { id: true, locationId: true },
                    loadEagerRelations: false,
                })
            )?.locationId;
        }
        if (locationId == null && typeof id === 'number') {
            locationId = (
                await this.repo.findOne({
                    where: { id },
                    select: { id: true, locationId: true },
                    loadEagerRelations: false,
                })
            )?.locationId;
        }
        if (locationId == null) return undefined;
        return (
            await this.locationRepo.findOne({
                where: { id: locationId },
                select: { id: true, businessId: true },
                loadEagerRelations: false,
            })
        )?.businessId;
    }

    public async resolveIdentity(
        dto: UpdateInventoryAreaCountDto | CreateInventoryAreaCountDto,
        id: number | string,
    ): Promise<InventoryAreaCountValidatorIdentity> {
        const isCreate = typeof id !== 'number';
        const currentItemIds =
            dto.countedInventoryItems !== undefined && !isCreate
                ? (
                      await this.areaItemRepo.find({
                          where: { parentInventoryCount: { id } },
                          select: { id: true },
                          loadEagerRelations: false,
                      })
                  ).map((i) => i.id)
                : [];

        return {
            inventoryAreaId: dto.inventoryAreaId,
            isCreate,
            countedInventoryItems: dto.countedInventoryItems,
            currentItemIds,
            businessId: await this.resolveBusinessId(dto.inventoryAreaId, id),
        };
    }
}
