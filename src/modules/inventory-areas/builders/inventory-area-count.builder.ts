import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryAreaCountDto } from '../dto/inventory-area-count/create-inventory-area-count.dto';
import { UpdateInventoryAreaCountDto } from '../dto/inventory-area-count/update-inventory-area-count.dto';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryArea } from '../entities/inventory-area.entity';

@Injectable()
export class InventoryAreaCountBuilder extends BuilderBase<InventoryAreaCount> {
    constructor(
        @InjectRepository(InventoryArea)
        private readonly areaRepo: Repository<InventoryArea>,

        @InjectRepository(InventoryAreaItem)
        private readonly areaItemRepo: Repository<InventoryAreaItem>,

        requestContextService: RequestContextService,
    ) {
        super(
            InventoryAreaCount,
            'InventoryAreaCountBuilder',
            requestContextService,
        );
    }

    protected createEntity(dto: CreateInventoryAreaCountDto): void {
        if (dto.inventoryAreaId !== undefined) {
            this.inventoryAreaById(dto.inventoryAreaId);
        }
    }

    protected updateEntity(dto: UpdateInventoryAreaCountDto): void {
        if (dto.inventoryAreaId !== undefined) {
            this.inventoryAreaById(dto.inventoryAreaId);
        }
    }

    public inventoryAreaById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.areaRepo.findOne({ where: { id } }),
            'inventoryArea',
            id,
        );
    }

    public inventoryAreaByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.areaRepo.findOne({ where: { name } }),
            'inventoryArea',
            name,
        );
    }

    public locationId(locationId: number): this {
        return this.setPropByVal('locationId', locationId);
    }

    public countedItemsById(ids: number[]): this {
        return this.setPropsByIds(
            async (ids: number[]) =>
                await this.areaItemRepo.find({ where: { id: In(ids) } }),
            'countedInventoryItems',
            ids,
        );
    }
}
