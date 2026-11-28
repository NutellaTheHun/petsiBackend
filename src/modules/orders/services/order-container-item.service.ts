import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { LocationScopedReadServiceBase } from '../../../common/base/location-scoped-read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    OrderContainerItem,
    OrderContainerItemEntity,
} from '../entities/order-container-item.entity';

/**
 * Read-only: contained items are written only through their order
 * (`OrderService`, each `orderedItems` row's `containerOrderMenuItems`).
 */
@Injectable()
export class OrderContainerItemService extends LocationScopedReadServiceBase<OrderContainerItemEntity> {
    constructor(
        @InjectRepository(OrderContainerItem)
        repo: Repository<OrderContainerItem>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'OrderContainerItemService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<OrderContainerItem>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'containedMenuItem') {
            query.leftJoinAndSelect('entity.containedMenuItem', 'menuItem');
            query.orderBy(`menuItem.name`, sortOrder);
        }
    }

    // filter by parentOrderMenuItem
    protected applyFilters(
        query: SelectQueryBuilder<OrderContainerItem>,
        filters: Record<string, string[]>,
    ): void {
        if (
            filters.parentOrderMenuItem &&
            filters.parentOrderMenuItem.length > 0
        ) {
            query.andWhere(
                'entity.parentOrderMenuItem IN (:...parentOrderMenuItems)',
                {
                    parentOrderMenuItems: filters.parentOrderMenuItem,
                },
            );
        }
    }
}
