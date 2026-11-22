import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ServiceBase } from '../../../common/base/service.base';
import { invalidateFindAllCache } from '../../../infrastructure/cache/cache.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryItemSizeRowDto } from '../dto/inventory-item-size/inventory-item-size-row.dto';
import { CreateInventoryItemDto } from '../dto/inventory-item/create-inventory-item.dto';
import { UpdateInventoryItemDto } from '../dto/inventory-item/update-inventory-item.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import {
    InventoryItem,
    InventoryItemEntity,
} from '../entities/inventory-item.entity';
import {
    applyInventoryItemSizeFields,
    buildInventoryItemSize,
} from '../utils/inventory-item-size-row';
import { InventoryItemValidator } from '../validators/inventory-item.validator';

@Injectable()
export class InventoryItemService extends ServiceBase<InventoryItemEntity> {
    /**
     * This module's cache, the one `InventoryItemController` caches lists in.
     * Property-injected so subclasses keep the constructor signature.
     */
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache;

    constructor(
        @InjectRepository(InventoryItem)
        repo: Repository<InventoryItem>,
        requestContextService: RequestContextService,
        @Inject(forwardRef(() => InventoryItemValidator))
        validator: InventoryItemValidator,
    ) {
        super(repo, 'InventoryItemService', requestContextService, validator);
    }

    protected async createEntity(
        dto: CreateInventoryItemDto,
        manager: EntityManager,
    ): Promise<InventoryItem> {
        const result = manager.create(InventoryItem, {
            name: dto.name,
            category: dto.categoryId ? { id: dto.categoryId } : null,
            vendor: dto.vendorId ? { id: dto.vendorId } : null,
            businessId: dto.businessId,
        });

        // Saved first: a size built against an unsaved item (which also lists
        // it in `sizes`) makes TypeORM issue an empty UPDATE.
        const saved = await manager.save(result);
        await this.syncSizes(manager, saved, [], dto.sizes ?? []);
        return await manager.save(saved);
    }

    protected async updateEntity(
        dto: UpdateInventoryItemDto,
        manager: EntityManager,
        entity: InventoryItem,
    ): Promise<void> {
        if (dto.categoryId !== undefined) {
            if (dto.categoryId === null) {
                entity.category = null;
            } else {
                const newCategory = manager.create(InventoryItemCategory, {
                    id: dto.categoryId,
                });
                entity.category = newCategory;
            }
        }

        if (dto.name !== undefined) {
            entity.name = dto.name;
        }

        if (dto.vendorId !== undefined) {
            if (dto.vendorId === null) {
                entity.vendor = null;
            } else {
                const newVendor = manager.create(InventoryItemVendor, {
                    id: dto.vendorId,
                });
                entity.vendor = newVendor;
            }
        }

        // A present array is the full set; omitted leaves the sizes alone.
        if (dto.sizes !== undefined) {
            await this.syncSizes(manager, entity, entity.sizes, dto.sizes);
        }
    }

    private async syncSizes(
        manager: EntityManager,
        item: InventoryItem,
        current: InventoryItemSize[],
        rows: InventoryItemSizeRowDto[],
    ): Promise<void> {
        await syncChildren(manager, {
            childClass: InventoryItemSize,
            parent: item,
            relation: 'sizes',
            current,
            rows,
            create: (row) => buildInventoryItemSize(manager, item, row),
            update: (size, row) =>
                applyInventoryItemSizeFields(manager, size, row),
        });
    }

    protected getUpdateDiffRelations(): string[] {
        return ['sizes'];
    }

    /**
     * Drops the cached inventory-item lists, for a writer outside this
     * module that changed items' sizes (an inventory count creating a new
     * size). Call it after the writer's transaction commits.
     */
    public async invalidateListCache(): Promise<void> {
        await invalidateFindAllCache(
            this.servicePrefix,
            this.cacheManager,
            this.getCacheInvalidationScope(),
        );
    }

    protected applySearch(
        query: SelectQueryBuilder<InventoryItem>,
        search: string,
    ): void {
        query.andWhere('(LOWER(entity.name) LIKE :search)', {
            search: `%${search.toLowerCase()}%`,
        });
    }

    protected applyFilters(
        query: SelectQueryBuilder<InventoryItem>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.category && filters.category.length > 0) {
            query.andWhere('entity.category IN (:...categories)', {
                categories: filters.category,
            });
        }

        if (filters.vendor && filters.vendor.length > 0) {
            query.andWhere('entity.vendor IN (:...vendors)', {
                vendors: filters.vendor,
            });
        }
        //filter for no category?

        // filter for no vendor?
    }

    protected applySortBy(
        query: SelectQueryBuilder<InventoryItem>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        } else if (sortBy === 'vendor') {
            query.leftJoinAndSelect('entity.vendor', 'vendor');
            query.orderBy('vendor.name', sortOrder, 'NULLS LAST');
        } else if (sortBy === 'category') {
            query.leftJoinAndSelect('entity.category', 'category');
            query.orderBy('category.name', sortOrder, 'NULLS LAST');
        }
    }
}
