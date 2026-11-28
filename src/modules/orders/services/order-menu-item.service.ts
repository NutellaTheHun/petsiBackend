import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { LocationScopedReadServiceBase } from '../../../common/base/location-scoped-read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    OrderMenuItem,
    OrderMenuItemEntity,
} from '../entities/order-menu-item.entity';

/**
 * Read-only: order items are written only through their order
 * (`OrderService`, `orderedItems` array).
 */
@Injectable()
export class OrderMenuItemService extends LocationScopedReadServiceBase<OrderMenuItemEntity> {
    constructor(
        @InjectRepository(OrderMenuItem)
        repo: Repository<OrderMenuItem>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'OrderMenuItemService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<OrderMenuItem>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'quantity') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
        if (sortBy === 'menuItem') {
            query.leftJoinAndSelect('entity.menuItem', 'menuItem');
            query.orderBy(`menuItem.name`, sortOrder);
        }
    }

    protected applyFilters(
        query: SelectQueryBuilder<OrderMenuItem>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.parentOrder && filters.parentOrder.length > 0) {
            query.andWhere('entity.parentOrder IN (:...parentOrders)', {
                parentOrders: filters.parentOrder,
            });
        }
    }
}
