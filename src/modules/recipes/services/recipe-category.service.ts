import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateRecipeCategoryDto } from '../dto/recipe-category/create-recipe-category.dto';
import { UpdateRecipeCategoryDto } from '../dto/recipe-category/update-recipe-category.dto';
import { RecipeSubCategoryRowDto } from '../dto/recipe-sub-category/recipe-sub-category-row.dto';
import {
    RecipeCategory,
    RecipeCategoryEntity,
} from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import {
    applyRecipeSubCategoryFields,
    buildRecipeSubCategory,
} from '../utils/recipe-sub-category-row';
import { RecipeCategoryValidator } from '../validators/recipe-category.validator';

/**
 * A category's `subCategories` is a full set of `RecipeSubCategoryRowDto`
 * rows, synced with `syncChildren`: rows without `id` are created (with the
 * category's business), rows with `id` update that sub-category, and
 * sub-categories left out are deleted. Their recipes stay, with no
 * sub-category (the recipe FK is `SET NULL`).
 */
@Injectable()
export class RecipeCategoryService extends ServiceBase<RecipeCategoryEntity> {
    constructor(
        @InjectRepository(RecipeCategory)
        repo: Repository<RecipeCategory>,
        requestContextService: RequestContextService,
        validator: RecipeCategoryValidator,
    ) {
        super(repo, 'RecipeCategoryService', requestContextService, validator);
    }

    protected async createEntity(
        dto: CreateRecipeCategoryDto,
        manager: EntityManager,
    ): Promise<RecipeCategory> {
        const result = manager.create(RecipeCategory, {
            name: dto.name,
            businessId: dto.businessId,
        });

        // Saved first: sub-categories need the category's id.
        const savedEntity = await manager.save(result);
        await this.syncSubCategories(
            manager,
            savedEntity,
            [],
            dto.subCategories ?? [],
        );
        return await manager.save(savedEntity);
    }

    protected async updateEntity(
        dto: UpdateRecipeCategoryDto,
        manager: EntityManager,
        entity: RecipeCategory,
    ): Promise<void> {
        if (dto.name !== undefined) {
            entity.name = dto.name;
        }

        // A present array is the full set; omitted leaves the sub-categories alone.
        if (dto.subCategories !== undefined) {
            await this.syncSubCategories(
                manager,
                entity,
                entity.subCategories ?? [],
                dto.subCategories,
            );
        }

        await manager.save(entity);
    }

    private async syncSubCategories(
        manager: EntityManager,
        category: RecipeCategory,
        current: RecipeSubCategory[],
        rows: RecipeSubCategoryRowDto[],
    ): Promise<void> {
        await syncChildren(manager, {
            childClass: RecipeSubCategory,
            parent: category,
            relation: 'subCategories',
            current,
            rows,
            create: (row) => buildRecipeSubCategory(manager, category, row),
            update: (subCategory, row) =>
                applyRecipeSubCategoryFields(subCategory, row),
        });
    }

    protected applySortBy(
        query: SelectQueryBuilder<RecipeCategory>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }

    /** `subCategories` is the current set `syncChildren` diffs the rows against. */
    protected getUpdateDiffRelations(): string[] {
        return ['subCategories'];
    }
}
