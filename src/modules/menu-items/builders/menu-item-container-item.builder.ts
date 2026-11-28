import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';

@Injectable()
export class MenuItemContainerItemBuilder extends BuilderBase<MenuItemContainerItem> {
    constructor(
        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,

        @InjectRepository(MenuItemSize)
        private readonly itemSizeRepo: Repository<MenuItemSize>,

        requestContextService: RequestContextService,
    ) {
        super(
            MenuItemContainerItem,
            'MenuItemComponentBuilder',
            requestContextService,
        );
    }

    // Seed-time only: container lines are written through their menu item,
    // so the fluent setters below are the whole API; the DTO hooks are unused.
    protected createEntity(): void {}

    protected updateEntity(): void {}

    public parentContainerById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.menuItemRepo.findOne({ where: { id } }),
            'parentMenuItem',
            id,
        );
    }

    public parentContainerByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.menuItemRepo.findOne({ where: { name } }),
            'parentMenuItem',
            name,
        );
    }

    public parentContainerSizeById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.itemSizeRepo.findOne({ where: { id } }),
            'parentItemSize',
            id,
        );
    }

    public containedItemById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.menuItemRepo.findOne({ where: { id } }),
            'containedMenuItem',
            id,
        );
    }

    public containedItemByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.menuItemRepo.findOne({ where: { name } }),
            'containedMenuItem',
            name,
        );
    }

    public containedItemSizeById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.itemSizeRepo.findOne({ where: { id } }),
            'containedItemSize',
            id,
        );
    }

    public quantity(amount: number): this {
        return this.setPropByVal('quantity', amount);
    }
}
