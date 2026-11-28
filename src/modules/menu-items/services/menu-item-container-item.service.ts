import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { ReadServiceBase } from '../../../common/base/read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    MenuItemContainerItem,
    MenuItemContainerItemEntity,
} from '../entities/menu-item-container-item.entity';

/**
 * Read-only: container lines are written only through their menu item
 * (`MenuItemService`, `containerMenuItems` array).
 */
@Injectable()
export class MenuItemContainerItemService extends ReadServiceBase<MenuItemContainerItemEntity> {
    constructor(
        @InjectRepository(MenuItemContainerItem)
        repo: Repository<MenuItemContainerItem>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'MenuItemContainerItemService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<MenuItemContainerItem>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'containedMenuItem') {
            query.leftJoinAndSelect('entity.containedMenuItem', 'menuItem');
            query.orderBy(`menuItem.name`, sortOrder);
        }
    }

    // filter by parentMenuItem
    protected applyFilters(
        query: SelectQueryBuilder<MenuItemContainerItem>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.parentMenuItem && filters.parentMenuItem.length > 0) {
            query.andWhere('entity.parentMenuItem IN (:...parentMenuItems)', {
                parentMenuItems: filters.parentMenuItem,
            });
        }
    }
}
