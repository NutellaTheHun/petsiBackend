import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { ReadServiceBase } from '../../../common/base/read-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    RecipeIngredient,
    RecipeIngredientEntity,
} from '../entities/recipe-ingredient.entity';

/**
 * Read-only: ingredients are written only through their recipe
 * (`RecipeService`, `ingredients` array).
 */
@Injectable()
export class RecipeIngredientService extends ReadServiceBase<RecipeIngredientEntity> {
    constructor(
        @InjectRepository(RecipeIngredient)
        repo: Repository<RecipeIngredient>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'RecipeIngredientService', requestContextService);
    }

    protected applySortBy(
        query: SelectQueryBuilder<RecipeIngredient>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'ingredient') {
            query
                .leftJoinAndSelect(
                    'entity.ingredientInventoryItem',
                    'inventoryItem',
                )
                .leftJoinAndSelect('entity.ingredientRecipe', 'recipe');

            query.orderBy(
                `COALESCE(inventoryItem.name, recipe.name)`,
                sortOrder,
            );
        }
    }

    // filter by recipe
    protected applyFilters(
        query: SelectQueryBuilder<RecipeIngredient>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.parentRecipe && filters.parentRecipe.length > 0) {
            query.andWhere('entity.parentRecipe IN (:...parentRecipes)', {
                parentRecipes: filters.parentRecipe,
            });
        }
    }
}
