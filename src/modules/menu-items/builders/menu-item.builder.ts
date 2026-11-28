import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateMenuItemDto } from '../dto/menu-item/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/menu-item/update-menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';

@Injectable()
export class MenuItemBuilder extends BuilderBase<MenuItem> {
    constructor(
        @InjectRepository(MenuItemCategory)
        private readonly categoryRepo: Repository<MenuItemCategory>,

        @InjectRepository(MenuItemSize)
        private readonly sizeRepo: Repository<MenuItemSize>,

        requestContextService: RequestContextService,
    ) {
        super(MenuItem, 'MenuItemBuilder', requestContextService);
    }

    protected createEntity(dto: CreateMenuItemDto): void {
        if (dto.name !== undefined) {
            this.name(dto.name);
        }

        if (dto.type !== undefined) {
            this.type(dto.type);
        }

        if (dto.variableMaxAmount !== undefined) {
            this.variableMaxAmount(dto.variableMaxAmount);
        }

        // Entities
        if (dto.sizeIds !== undefined) {
            this.validSizesById(dto.sizeIds);
        }
        if (dto.categoryId !== undefined) {
            this.categorybyId(dto.categoryId);
        }
    }

    protected updateEntity(dto: UpdateMenuItemDto): void {
        if (dto.name !== undefined) {
            this.name(dto.name);
        }

        if (dto.type !== undefined) {
            this.type(dto.type);
        }

        if (dto.variableMaxAmount !== undefined) {
            this.variableMaxAmount(dto.variableMaxAmount);
        }

        // Entities
        if (dto.sizeIds !== undefined) {
            this.validSizesById(dto.sizeIds);
        }
        if (dto.categoryId !== undefined) {
            this.categorybyId(dto.categoryId);
        }
    }

    public name(name: string): this {
        return this.setPropByVal('name', name);
    }

    public type(type: string): this {
        return this.setPropByVal('type', type);
    }

    public variableMaxAmount(val: number | null): this {
        return this.setPropByVal('variableMaxAmount', val);
    }

    public containerMenuItems(val: MenuItemContainerItem[]): this {
        return this.setPropByVal('containerMenuItems', val);
    }

    public validSizesById(ids: number[]): this {
        return this.setPropsByIds(
            async (ids: number[]) =>
                await this.sizeRepo.find({ where: { id: In(ids) } }),
            'sizes',
            ids,
        );
    }

    public categorybyId(id: number | null): this {
        if (id === null) {
            return this.setPropByVal('category', null);
        }
        return this.setPropById(
            async (id: number) =>
                await this.categoryRepo.findOne({ where: { id } }),
            'category',
            id,
        );
    }

    public categorybyName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.categoryRepo.findOne({ where: { name } }),
            'category',
            name,
        );
    }
}
