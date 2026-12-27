import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { ReadServiceBase } from '../../../common/base/read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    TemplateMenuItem,
    TemplateMenuItemEntity,
} from '../entities/template-menu-item.entity';

/**
 * Read-only: template items are written only through their template
 * (`TemplateService`, `templateMenuItems` array).
 */
@Injectable()
export class TemplateMenuItemService extends ReadServiceBase<TemplateMenuItemEntity> {
    constructor(
        @InjectRepository(TemplateMenuItem)
        repo: Repository<TemplateMenuItem>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'TemplateMenuItemService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<TemplateMenuItem>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'tablePosIndex') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }

    // filter by template
    protected applyFilters(
        query: SelectQueryBuilder<TemplateMenuItem>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.parentTemplate && filters.parentTemplate.length > 0) {
            query.andWhere('entity.parentTemplate IN (:...parentTemplates)', {
                parentTemplates: filters.parentTemplate,
            });
        }
    }
}
