import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { ComposerBase } from '../../../../common/base/composer.base';
import { ResolverContext } from '../../../../common/types/resolver-context.type';
import { CreateRecipeSubCategoryDto } from '../../dto/recipe-sub-category/create-recipe-sub-category.dto';
import { NestedCreateRecipeSubCategoryDto } from '../../dto/recipe-sub-category/nested-create-recipe-sub-category.dto';
import { UpdateRecipeSubCategoryDto } from '../../dto/recipe-sub-category/update-recipe-sub-category.dto';
import {
    RecipeSubCategory,
    RecipeSubCategoryEntity,
} from '../../entities/recipe-sub-category.entity';

/**
 * A nested sub-category takes its parent category's business: the parent
 * passes `parentCategoryId` and `businessId` in the resolver context.
 */
@Injectable()
export class RecipeSubCategoryComposer extends ComposerBase<RecipeSubCategoryEntity> {
    protected readonly entityClass = RecipeSubCategory;

    protected async createInTransaction(
        dto: CreateRecipeSubCategoryDto,
        manager: EntityManager,
    ): Promise<RecipeSubCategory> {
        const result = manager.create(RecipeSubCategory, {
            name: dto.name,
            parentCategory: { id: dto.parentCategoryId },
            businessId: dto.businessId,
        });
        return result;
    }

    protected async updateInTransaction(
        dto: UpdateRecipeSubCategoryDto,
        manager: EntityManager,
        entity: RecipeSubCategory,
    ): Promise<void> {
        if (dto.name !== undefined) {
            entity.name = dto.name;
        }
    }

    protected resolveCreateDto(
        dto: NestedCreateRecipeSubCategoryDto,
        context?: ResolverContext,
    ): CreateRecipeSubCategoryDto {
        if (!context?.parentCategoryId) {
            throw new Error('Parent category id is required');
        }
        if (!context.businessId) {
            throw new Error('Parent category business id is required');
        }
        return {
            name: dto.name,
            parentCategoryId: context.parentCategoryId,
            businessId: context.businessId,
        };
    }
}
