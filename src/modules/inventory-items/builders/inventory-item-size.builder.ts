import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { AppUnit } from '../../../common/units';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItem } from '../entities/inventory-item.entity';

@Injectable()
export class InventoryItemSizeBuilder extends BuilderBase<InventoryItemSize> {
    constructor(
        @InjectRepository(InventoryItem)
        private readonly itemRepo: Repository<InventoryItem>,

        @InjectRepository(InventoryItemPackage)
        private readonly packageRepo: Repository<InventoryItemPackage>,

        requestContextService: RequestContextService,
    ) {
        super(
            InventoryItemSize,
            'InventoryItemSizeBuilder',
            requestContextService,
        );
    }

    // Seed-time only: sizes are written through their inventory item (or a
    // count's `newItemSize`), so the fluent setters below are the whole API;
    // the DTO hooks are unused.
    protected createEntity(): void {}

    protected updateEntity(): void {}

    public unit(value: AppUnit): this {
        return this.setPropByVal('unit', value);
    }

    public packageById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.packageRepo.findOne({ where: { id } }),
            'package',
            id,
        );
    }

    public packageByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.packageRepo.findOne({ where: { name } }),
            'package',
            name,
        );
    }

    public inventoryItemById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.itemRepo.findOne({ where: { id } }),
            'inventoryItem',
            id,
        );
    }

    public inventoryItemByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.itemRepo.findOne({ where: { name } }),
            'inventoryItem',
            name,
        );
    }

    public costByValue(val: number | null): this {
        return this.setPropByVal('cost', val ? String(val) : null);
    }

    public measureAmount(amount: number): this {
        return this.setPropByVal('measureAmount', amount);
    }
}
