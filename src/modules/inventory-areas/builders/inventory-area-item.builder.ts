import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { InventoryItemSize } from '../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';

@Injectable()
export class InventoryAreaItemBuilder extends BuilderBase<InventoryAreaItem> {
    constructor(
        @InjectRepository(InventoryAreaCount)
        private readonly countRepo: Repository<InventoryAreaCount>,

        @InjectRepository(InventoryItem)
        private readonly itemRepo: Repository<InventoryItem>,

        @InjectRepository(InventoryItemSize)
        private readonly sizeRepo: Repository<InventoryItemSize>,

        requestContextService: RequestContextService,
    ) {
        super(
            InventoryAreaItem,
            'InventoryAreaItemBuilder',
            requestContextService,
        );
    }

    // Seed-time only: count items are written through their count, so the
    // fluent setters below are the whole API; the DTO hooks are unused.
    protected createEntity(): void {}

    protected updateEntity(): void {}

    public countedItemById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.itemRepo.findOne({ where: { id } }),
            'countedInventoryItem',
            id,
        );
    }

    public countedItemByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.itemRepo.findOne({ where: { name } }),
            'countedInventoryItem',
            name,
        );
    }

    public amount(amount: number): this {
        if (amount === null) {
            return this.setPropByVal('amount', 1);
        }
        return this.setPropByVal('amount', amount);
    }

    public countedItemSizeById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.sizeRepo.findOne({ where: { id } }),
            'countedItemSize',
            id,
        );
    }

    public parentInventoryCountById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.countRepo.findOne({ where: { id } }),
            'parentInventoryCount',
            id,
        );
    }

    public locationId(locationId: number): this {
        return this.setPropByVal('locationId', locationId);
    }
}
