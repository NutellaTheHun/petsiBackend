import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryAreaDto } from '../dto/inventory-area/inventory-area.dto';
import {
    InventoryArea,
    InventoryAreaEntity,
} from '../entities/inventory-area.entity';
import { InventoryAreaValidator } from '../validators/inventory-area.validator';

@Injectable()
export class InventoryAreaService extends ServiceBase<InventoryAreaEntity> {
    constructor(
        @InjectRepository(InventoryArea)
        repo: Repository<InventoryArea>,

        requestContextService: RequestContextService,
        validator: InventoryAreaValidator,
    ) {
        super(repo, 'InventoryAreaService', requestContextService, validator);
    }

    protected async createEntity(
        dto: InventoryAreaDto,
        manager: EntityManager,
    ): Promise<InventoryArea> {
        const result = manager.create(InventoryArea, {
            name: dto.name,
        });
        return await manager.save(result);
    }
    /** Applies the full DTO. `version` is the base's. */
    protected updateEntity(
        dto: InventoryAreaDto,
        _manager: EntityManager,
        entity: InventoryArea,
    ): Promise<void> {
        entity.name = dto.name;
        return Promise.resolve();
    }

    protected applySortBy(
        query: SelectQueryBuilder<InventoryArea>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
