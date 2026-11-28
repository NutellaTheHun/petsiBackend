import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemVendorDto } from '../dto/inventory-item-vendor/create-inventory-item-vendor.dto';
import { UpdateInventoryItemVendorDto } from '../dto/inventory-item-vendor/update-inventory-item-vendor.dto';
import {
    InventoryItemVendor,
    InventoryItemVendorEntity,
} from '../entities/inventory-item-vendor.entity';
import { InventoryItemVendorValidator } from '../validators/inventory-item-vendor.validator';

@Injectable()
export class InventoryItemVendorService extends ServiceBase<InventoryItemVendorEntity> {
    constructor(
        @InjectRepository(InventoryItemVendor)
        repo: Repository<InventoryItemVendor>,
        requestContextService: RequestContextService,
        validator: InventoryItemVendorValidator,
    ) {
        super(
            repo,
            'InventoryItemVendorService',
            requestContextService,
            validator,
        );
    }

    protected async createEntity(
        dto: CreateInventoryItemVendorDto,
        manager: EntityManager,
    ): Promise<InventoryItemVendor> {
        const result = manager.create(InventoryItemVendor, {
            name: dto.name,
            businessId: dto.businessId,
        });
        return await manager.save(result);
    }

    protected async updateEntity(
        dto: UpdateInventoryItemVendorDto,
        manager: EntityManager,
        entity: InventoryItemVendor,
    ): Promise<void> {
        if (dto.name !== undefined) {
            entity.name = dto.name;
        }
        await manager.save(entity);
    }

    protected applySortBy(
        query: SelectQueryBuilder<InventoryItemVendor>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
