import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { LocationScopedReadServiceBase } from '../../../common/base/location-scoped-read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    InventoryAreaItem,
    InventoryAreaItemEntity,
} from '../entities/inventory-area-item.entity';

/**
 * Read-only: count items are written only through their count
 * (`InventoryAreaCountService`, `countedInventoryItems` array).
 */
@Injectable()
export class InventoryAreaItemService extends LocationScopedReadServiceBase<InventoryAreaItemEntity> {
    constructor(
        @InjectRepository(InventoryAreaItem)
        repo: Repository<InventoryAreaItem>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryAreaItemService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<InventoryAreaItem>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'countedInventoryItem') {
            query.leftJoinAndSelect(
                'entity.countedInventoryItem',
                'inventoryItem',
            );
            query.orderBy(`inventoryItem.name`, sortOrder);
        }
        if (sortBy === 'amount') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }

    protected applySearch(
        query: SelectQueryBuilder<InventoryAreaItem>,
        search: string,
    ): void {
        query
            .leftJoin('entity.countedInventoryItem', 'inventoryItem')
            .andWhere('(LOWER(inventoryItem.name) LIKE :search)', {
                search: `%${search.toLowerCase()}%`,
            });
    }

    protected applyFilters(
        query: SelectQueryBuilder<InventoryAreaItem>,
        filters: Record<string, string[]>,
    ): void {
        if (
            filters.inventoryAreaCount &&
            filters.inventoryAreaCount.length > 0
        ) {
            query.andWhere(
                'entity.parentInventoryCount IN (:...inventoryAreaCounts)',
                {
                    inventoryAreaCounts: filters.inventoryAreaCount,
                },
            );
        }
    }
}
