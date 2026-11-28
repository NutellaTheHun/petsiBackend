import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemCategoryDto } from '../dto/inventory-item-category/create-inventory-item-category.dto';
import { UpdateInventoryItemCategoryDto } from '../dto/inventory-item-category/update-inventory-item-category.dto';
import {
    InventoryItemCategory,
    InventoryItemCategoryEntity,
} from '../entities/inventory-item-category.entity';
import { InventoryItemCategoryValidator } from '../validators/inventory-item-category.validator';

@Injectable()
export class InventoryItemCategoryService extends ServiceBase<InventoryItemCategoryEntity> {
    constructor(
        @InjectRepository(InventoryItemCategory)
        repo: Repository<InventoryItemCategory>,
        requestContextService: RequestContextService,
        validator: InventoryItemCategoryValidator,
    ) {
        super(
            repo,
            'InventoryItemCategoryService',
            requestContextService,
            validator,
        );
    }

    protected async createEntity(
        dto: CreateInventoryItemCategoryDto,
        manager: EntityManager,
    ): Promise<InventoryItemCategory> {
        const result = manager.create(InventoryItemCategory, {
            name: dto.name,
            businessId: dto.businessId,
        });
        return await manager.save(result);
    }

    protected async updateEntity(
        dto: UpdateInventoryItemCategoryDto,
        manager: EntityManager,
        entity: InventoryItemCategory,
    ): Promise<void> {
        if (dto.name !== undefined) {
            entity.name = dto.name;
        }
        await manager.save(entity);
    }

    protected applySortBy(
        query: SelectQueryBuilder<InventoryItemCategory>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
