import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';

@Injectable()
export class TemplateMenuItemBuilder extends BuilderBase<TemplateMenuItem> {
    constructor(
        @InjectRepository(Template)
        private readonly templateRepo: Repository<Template>,

        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,

        requestContextService: RequestContextService,
    ) {
        super(
            TemplateMenuItem,
            'TemplateMenuItemBuilder',
            requestContextService,
        );
    }

    // Seed-time only: template items are written through their template, so
    // the fluent setters below are the whole API; the DTO hooks are unused.
    protected createEntity(): void {}

    protected updateEntity(): void {}

    public displayName(name: string): this {
        return this.setPropByVal('displayName', name);
    }

    public menuItemById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.menuItemRepo.findOne({ where: { id } }),
            'menuItem',
            id,
        );
    }

    public menuItemByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.menuItemRepo.findOne({ where: { name } }),
            'menuItem',
            name,
        );
    }

    public tablePosIndex(pos: number): this {
        return this.setPropByVal('tablePosIndex', pos);
    }

    public parentTemplateById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.templateRepo.findOne({ where: { id } }),
            'parentTemplate',
            id,
        );
    }

    public parentTemplateByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.templateRepo.findOne({ where: { name } }),
            'parentTemplate',
            name,
        );
    }
}
