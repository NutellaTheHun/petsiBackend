import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { ReadServiceBase } from '../../../common/base/read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    InventoryItemSize,
    InventoryItemSizeEntity,
} from '../entities/inventory-item-size.entity';

/**
 * Read-only: sizes are written only through their inventory item
 * (`InventoryItemService`, `sizes` array).
 */
@Injectable()
export class InventoryItemSizeService extends ReadServiceBase<InventoryItemSizeEntity> {
    constructor(
        @InjectRepository(InventoryItemSize)
        repo: Repository<InventoryItemSize>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryItemSizeService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<InventoryItemSize>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'cost') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
