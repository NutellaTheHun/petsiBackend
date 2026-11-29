import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryItemSizeRowDto } from '../dto/inventory-item-size/inventory-item-size-row.dto';
import { InventoryItemDto } from '../dto/inventory-item/inventory-item.dto';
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
        dto: InventoryItemDto,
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
        await this.syncSizes(manager, saved, [], dto.sizes);
        return await manager.save(saved);
    }

    /**
     * Applies the full DTO: every field is present (`null` clears category
     * or vendor) and `sizes` is the full set. `businessId` never changes (the
     * validator rejects a different value), and `version` is the base's.
     */
    protected async updateEntity(
        dto: InventoryItemDto,
        manager: EntityManager,
        entity: InventoryItem,
    ): Promise<void> {
        entity.name = dto.name;
        entity.category =
            dto.categoryId === null
                ? null
                : manager.create(InventoryItemCategory, { id: dto.categoryId });
        entity.vendor =
            dto.vendorId === null
                ? null
                : manager.create(InventoryItemVendor, { id: dto.vendorId });
        await this.syncSizes(manager, entity, entity.sizes, dto.sizes);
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
