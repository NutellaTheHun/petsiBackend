import {
    forwardRef,
    Inject,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { LocationScopedServiceBase } from '../../../common/base/location-scoped-service.base';
import { InventoryItemSize } from '../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { InventoryItemService } from '../../inventory-items/services/inventory-item.service';
import {
    buildInventoryItemSize,
    inventoryItemSizeKey,
} from '../../inventory-items/utils/inventory-item-size-row';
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
import { InventoryAreaCountValidator } from '../validators/inventory-area-count.validator';

/**
 * A count's `countedInventoryItems` is a full set of `InventoryAreaItemRowDto`
 * rows, synced with `syncChildren`. A row's size is an existing size id or a
 * `newItemSize`, created on the counted item in the same transaction. Within
 * one write, new sizes with the same item,
 * package, unit and measure amount share one size, and one matching an
 * existing size of the item reuses it. Creating a size bumps the item's
 * version (inventory-items service) and drops that module's cache for it
 * after commit.
 */
@Injectable()
export class InventoryAreaCountService extends LocationScopedServiceBase<InventoryAreaCountEntity> {
    constructor(
        @InjectRepository(InventoryAreaCount)
        repo: Repository<InventoryAreaCount>,
        requestContextService: RequestContextService,
        @Inject(forwardRef(() => InventoryAreaCountValidator))
        validator: InventoryAreaCountValidator,

        private readonly inventoryItemService: InventoryItemService,
    ) {
        super(
            repo,
            'InventoryAreaCountService',
            requestContextService,
            validator,
        );
    }

    protected async createEntity(
        dto: CreateInventoryAreaCountDto,
        manager: EntityManager,
    ): Promise<InventoryAreaCount> {
        const area = await manager.findOne(InventoryArea, {
            where: { id: dto.inventoryAreaId },
        });
        if (!area) {
            throw new NotFoundException();
        }
        // CreateInventoryAreaCountDto has no client-facing locationId — the
        // location is derived from the referenced InventoryArea, so
        // authorization (skipped by LocationScopedServiceBase.create()'s
        // generic pre-check, since createDto.locationId is undefined here)
        // must happen here instead.
        this.assertLocationAuthorized(area.locationId);

        const entity = manager.create(InventoryAreaCount, {
            inventoryArea: { id: dto.inventoryAreaId },
            locationId: area.locationId,
        });

        // Saved first: count items built against an unsaved count (which also
        // lists them) make TypeORM issue an empty UPDATE.
        const savedEntity = await manager.save(entity);
        await this.syncCountedItems(
            manager,
            savedEntity,
            [],
            dto.countedInventoryItems ?? [],
        );
        return await manager.save(savedEntity);
    }

    protected async updateEntity(
        dto: UpdateInventoryAreaCountDto,
        manager: EntityManager,
        entity: InventoryAreaCount,
    ): Promise<void> {
        if (dto.inventoryAreaId !== undefined) {
            const area = await manager.findOne(InventoryArea, {
                where: { id: dto.inventoryAreaId },
            });
            if (!area) {
                throw new NotFoundException();
            }
            // Moving a count to a different area can move it to a different
            // location too — authorize the new (derived) location the same
            // way createEntity does, since there's no client-facing
            // locationId for LocationScopedServiceBase.update() to check.
            this.assertLocationAuthorized(area.locationId);

            entity.inventoryArea = manager.create(InventoryArea, {
                id: dto.inventoryAreaId,
            });
            entity.locationId = area.locationId;
        }

        // A present array is the full set; omitted leaves the items alone.
        if (dto.countedInventoryItems !== undefined) {
            await this.syncCountedItems(
                manager,
                entity,
                entity.countedInventoryItems ?? [],
                dto.countedInventoryItems,
            );
        }
    }

    /**
     * Per count, the inventory items its current write created a size of.
     * Each one's version is bumped in the write's transaction (once per
     * write), and its cache keys are dropped after commit.
     */
    private readonly createdSizes = new WeakMap<
        InventoryAreaCount,
        Set<number>
    >();

    private async syncCountedItems(
        manager: EntityManager,
        count: InventoryAreaCount,
        current: InventoryAreaItem[],
        rows: InventoryAreaItemRowDto[],
    ): Promise<void> {
        const resolveSize = this.sizeResolver(manager, count);
        await syncChildren(manager, {
            childClass: InventoryAreaItem,
            parent: count,
            relation: 'countedInventoryItems',
            current,
            rows,
            create: async (row) =>
                manager.create(InventoryAreaItem, {
                    parentInventoryCount: { id: count.id },
                    locationId: count.locationId,
                    countedInventoryItem: { id: row.countedInventoryItemId },
                    amount: row.amount,
                    countedItemSize: await resolveSize(row),
                }),
            update: async (item, row) => {
                item.locationId = count.locationId;
                item.countedInventoryItem = manager.create(InventoryItem, {
                    id: row.countedInventoryItemId,
                });
                item.amount = row.amount;
                item.countedItemSize = await resolveSize(row);
            },
        });
    }

    /**
     * Resolves each row's size for one write: an existing size by id, or the
     * row's `newItemSize`, deduped within the write and reused when it
     * matches an existing size of the item. A new size is saved once, in the
     * write's transaction, and shared by every row that names it.
     */
    private sizeResolver(
        manager: EntityManager,
        count: InventoryAreaCount,
    ): (row: InventoryAreaItemRowDto) => Promise<InventoryItemSize> {
        const byKey = new Map<string, InventoryItemSize>();
        return async (row) => {
            if (row.countedItemSizeId != null) {
                return manager.create(InventoryItemSize, {
                    id: row.countedItemSizeId,
                });
            }
            const fields = row.newItemSize;
            if (!fields) {
                // the validator reports neither as INCONSISTENT_STATE first
                throw new Error('A count row needs a size id or a new size');
            }
            const itemId = row.countedInventoryItemId;
            const key = `${itemId}|${inventoryItemSizeKey(fields)}`;
            let size = byKey.get(key);
            if (!size) {
                const existing = await manager.findOne(InventoryItemSize, {
                    where: {
                        inventoryItem: { id: itemId },
                        package: { id: fields.packageId },
                        unit: fields.unit,
                        measureAmount: fields.measureAmount,
                    },
                    select: { id: true },
                    order: { id: 'ASC' },
                    loadEagerRelations: false,
                });
                if (existing) {
                    size = manager.create(InventoryItemSize, {
                        id: existing.id,
                    });
                } else {
                    // Saved here rather than through the count item's
                    // `countedItemSize` cascade: TypeORM's cascade inserts
                    // one unsaved size once per count item that references
                    // it, which would undo the dedupe.
                    size = await manager.save(
                        buildInventoryItemSize(manager, { id: itemId }, fields),
                    );
                    await this.bumpItemForCreatedSize(manager, count, itemId);
                }
                byKey.set(key, size);
            }
            return size;
        };
    }

    protected async afterCreateCommitted(
        entity: InventoryAreaCount,
    ): Promise<void> {
        await this.invalidateItemListIfSizesCreated(entity);
    }

    protected async afterUpdateCommitted(
        entity: InventoryAreaCount,
    ): Promise<void> {
        await this.invalidateItemListIfSizesCreated(entity);
    }

    /**
     * A new size is a write to its inventory item: bumps the item's version
     * inside this write's transaction, through the inventory-items service
     * (once per item per write).
     */
    private async bumpItemForCreatedSize(
        manager: EntityManager,
        count: InventoryAreaCount,
        itemId: number,
    ): Promise<void> {
        const itemIds = this.createdSizes.get(count) ?? new Set<number>();
        this.createdSizes.set(count, itemIds);
        if (itemIds.has(itemId)) return;
        itemIds.add(itemId);
        await this.inventoryItemService.incrementVersion(manager, [itemId]);
    }

    /**
     * After commit, drops the inventory-items cache (each bumped item's
     * `findOne` keys and the lists) through that module's service.
     */
    private async invalidateItemListIfSizesCreated(
        count: InventoryAreaCount,
    ): Promise<void> {
        const itemIds = this.createdSizes.get(count);
        if (!itemIds) return;
        this.createdSizes.delete(count);
        await this.inventoryItemService.invalidateCache([...itemIds]);
    }

    protected applySearch(
        query: SelectQueryBuilder<InventoryAreaCount>,
        search: string,
    ): void {
        query.distinct(true);

        query
            .leftJoin('entity.countedInventoryItems', 'areaItem')
            .leftJoin('areaItem.countedInventoryItem', 'inventoryItem')
            .andWhere('(LOWER(inventoryItem.name) LIKE :search)', {
                search: `%${search.toLowerCase()}%`,
            });
    }

    /**
     * Filters by inventoryArea id.
     * @param query The query builder to filter.
     * @param filters The filters to apply. <propertyName(entity), id>
     */
    protected applyFilters(
        query: SelectQueryBuilder<InventoryAreaCount>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.inventoryArea && filters.inventoryArea.length > 0) {
            query.andWhere('entity.inventoryArea IN (:...inventoryAreas)', {
                inventoryAreas: filters.inventoryArea,
            });
        }
    }

    protected applyDate(
        query: SelectQueryBuilder<InventoryAreaCount>,
        startDate: string,
        endDate?: string,
        _dateBy?: string,
    ): void {
        query.andWhere(`DATE(entity.countDate) >= :startDate`, { startDate });

        if (endDate) {
            query.andWhere(`DATE(entity.countDate) <= :endDate`, { endDate });
        }
    }

    protected applySortBy(
        query: SelectQueryBuilder<InventoryAreaCount>,
        sortBy: string,
        sortOrder?: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'countDate') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        } else if (sortBy === 'inventoryArea') {
            query.leftJoinAndSelect('entity.inventoryArea', 'area');
            query.orderBy(`area.name`, sortOrder);
        }
    }

    protected getUpdateDiffRelations(): string[] {
        return ['inventoryArea', 'countedInventoryItems'];
    }
}
