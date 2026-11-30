import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { LabelDto } from '../dto/label/label.dto';
import { LabelType } from '../entities/label-type.entity';
import { Label, LabelEntity } from '../entities/label.entity';
import { LabelValidator } from '../validators/label.validator';

@Injectable()
export class LabelService extends ServiceBase<LabelEntity> {
    constructor(
        @InjectRepository(Label)
        repo: Repository<Label>,
        requestContextService: RequestContextService,
        validator: LabelValidator,
    ) {
        super(repo, 'LabelService', requestContextService, validator);
    }

    protected async createEntity(
        dto: LabelDto,
        manager: EntityManager,
    ): Promise<Label> {
        const result = manager.create(Label, {
            menuItem: { id: dto.menuItemId },
            imageUrl: dto.imageUrl,
            labelType: { id: dto.labelTypeId },
        });
        return await manager.save(result);
    }

    /**
     * Applies the full DTO. `version` is the base's, and the base saves the
     * entity afterwards.
     */
    protected updateEntity(
        dto: LabelDto,
        manager: EntityManager,
        entity: Label,
    ): Promise<void> {
        entity.imageUrl = dto.imageUrl;
        entity.labelType = manager.create(LabelType, { id: dto.labelTypeId });
        entity.menuItem = manager.create(MenuItem, { id: dto.menuItemId });
        return Promise.resolve();
    }

    protected applySearch(
        query: SelectQueryBuilder<Label>,
        search: string,
    ): void {
        query
            .leftJoin('entity.menuItem', 'menuItem')
            .andWhere('(LOWER(menuItem.name) LIKE :search)', {
                search: `%${search.toLowerCase()}%`,
            });
    }

    protected applyFilters(
        query: SelectQueryBuilder<Label>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.labelType && filters.labelType.length > 0) {
            query.andWhere('entity.labelType IN (:...labelTypes)', {
                labelTypes: filters.labelType,
            });
        }
    }

    protected applySortBy(
        query: SelectQueryBuilder<Label>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'labelType') {
            query.leftJoinAndSelect('entity.labelType', 'labelType');
            query.orderBy('labelType.name', sortOrder);
        }
    }

    protected getUpdateDiffRelations(): string[] {
        return ['menuItem', 'labelType'];
    }
}
