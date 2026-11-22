import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { TemplateMenuItemRowDto } from '../dto/template-menu-item/template-menu-item-row.dto';
import { CreateTemplateDto } from '../dto/template/create-template.dto';
import { UpdateTemplateDto } from '../dto/template/update-template.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template, TemplateEntity } from '../entities/template.entity';
import {
    applyTemplateMenuItemFields,
    buildTemplateMenuItem,
} from '../utils/template-menu-item-row';
import { TemplateValidator } from '../validators/template.validator';

/**
 * A template's `templateMenuItems` is a full set of `TemplateMenuItemRowDto`
 * rows, synced with `syncChildren`: rows without `id` are created, rows with
 * `id` update that template item, and template items left out are deleted.
 */
@Injectable()
export class TemplateService extends ServiceBase<TemplateEntity> {
    constructor(
        @InjectRepository(Template)
        repo: Repository<Template>,
        requestContextService: RequestContextService,
        validator: TemplateValidator,
    ) {
        super(repo, 'TemplateService', requestContextService, validator);
    }

    protected async createEntity(
        dto: CreateTemplateDto,
        manager: EntityManager,
    ): Promise<Template> {
        const entity = manager.create(Template, {
            name: dto.name,
            businessId: dto.businessId,
        });

        // Saved first: template items need the template's id.
        const savedEntity = await manager.save(entity);
        await this.syncTemplateMenuItems(
            manager,
            savedEntity,
            [],
            dto.templateMenuItems ?? [],
        );
        return await manager.save(savedEntity);
    }

    protected async updateEntity(
        dto: UpdateTemplateDto,
        manager: EntityManager,
        entity: Template,
    ): Promise<void> {
        if (dto.name !== undefined) {
            entity.name = dto.name;
        }

        // A present array is the full set; omitted leaves the items alone.
        if (dto.templateMenuItems !== undefined) {
            await this.syncTemplateMenuItems(
                manager,
                entity,
                entity.templateMenuItems ?? [],
                dto.templateMenuItems,
            );
        }

        await manager.save(entity);
    }

    private async syncTemplateMenuItems(
        manager: EntityManager,
        template: Template,
        current: TemplateMenuItem[],
        rows: TemplateMenuItemRowDto[],
    ): Promise<void> {
        await syncChildren(manager, {
            childClass: TemplateMenuItem,
            parent: template,
            relation: 'templateMenuItems',
            current,
            rows,
            create: (row) => buildTemplateMenuItem(manager, template, row),
            update: (item, row) =>
                applyTemplateMenuItemFields(manager, item, row),
        });
    }

    protected applySearch(
        query: SelectQueryBuilder<Template>,
        search: string,
    ): void {
        query.andWhere('(LOWER(entity.name) LIKE :search)', {
            search: `%${search.toLowerCase()}%`,
        });
    }

    protected applySortBy(
        query: SelectQueryBuilder<Template>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }

    /** `templateMenuItems` is the current set `syncChildren` diffs the rows against. */
    protected getUpdateDiffRelations(): string[] {
        return ['templateMenuItems'];
    }
}
