import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { ReadServiceBase } from '../../../common/base/read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    RecipeSubCategory,
    RecipeSubCategoryEntity,
} from '../entities/recipe-sub-category.entity';

/**
 * Read-only: sub-categories are written only through their category
 * (`RecipeCategoryService`, `subCategories` array).
 */
@Injectable()
export class RecipeSubCategoryService extends ReadServiceBase<RecipeSubCategoryEntity> {
    constructor(
        @InjectRepository(RecipeSubCategory)
        repo: Repository<RecipeSubCategory>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'RecipeSubCategoryService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<RecipeSubCategory>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }

    // filter by category
    protected applyFilters(
        query: SelectQueryBuilder<RecipeSubCategory>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.parentCategory && filters.parentCategory.length > 0) {
            query.andWhere('entity.parentCategory IN (:...parentCategories)', {
                parentCategories: filters.parentCategory,
            });
        }
    }
}
