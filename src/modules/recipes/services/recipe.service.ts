import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ServiceBase } from '../../../common/base/service.base';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RecipeIngredientRowDto } from '../dto/recipe-ingredient/recipe-ingredient-row.dto';
import { RecipeDto } from '../dto/recipe/recipe.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe, RecipeEntity } from '../entities/recipe.entity';
import {
    applyRecipeIngredientFields,
    buildRecipeIngredient,
} from '../utils/recipe-ingredient-row';
import { RecipeValidator } from '../validators/recipe.valdiator';

/**
 * A recipe's `ingredients` is a full set of `RecipeIngredientRowDto` rows,
 * synced with `syncChildren`: rows without `id` are created, rows with `id`
 * update that ingredient, and ingredients left out are deleted.
 */
@Injectable()
export class RecipeService extends ServiceBase<RecipeEntity> {
    constructor(
        @InjectRepository(Recipe)
        repo: Repository<Recipe>,
        requestContextService: RequestContextService,
        validator: RecipeValidator,
    ) {
        super(repo, 'RecipeService', requestContextService, validator);
    }

    protected async createEntity(
        dto: RecipeDto,
        manager: EntityManager,
    ): Promise<Recipe> {
        const result = manager.create(Recipe, { businessId: dto.businessId });
        this.applyFields(manager, result, dto);

        // Saved first: ingredients built against an unsaved recipe (which
        // also lists them) make TypeORM issue an empty UPDATE.
        const savedResult = await manager.save(result);
        await this.syncIngredients(manager, savedResult, [], dto.ingredients);
        return await manager.save(savedResult);
    }

    /**
     * Applies the full DTO: every field is present (`null` clears it) and
     * `ingredients` is the full set. `businessId` never changes (the
     * validator rejects a different value), and `version` is the base's.
     * The base saves the entity afterwards.
     */
    protected async updateEntity(
        dto: RecipeDto,
        manager: EntityManager,
        entity: Recipe,
    ): Promise<void> {
        this.applyFields(manager, entity, dto);
        await this.syncIngredients(
            manager,
            entity,
            entity.ingredients ?? [],
            dto.ingredients,
        );
    }

    /** Copies the DTO's scalar fields and references onto the recipe. */
    private applyFields(
        manager: EntityManager,
        recipe: Recipe,
        dto: RecipeDto,
    ): void {
        recipe.name = dto.name;
        recipe.isIngredient = dto.isIngredient;
        recipe.producedMenuItem =
            dto.producedMenuItemId === null
                ? null
                : manager.create(MenuItem, { id: dto.producedMenuItemId });
        recipe.batchResultQuantity = dto.batchResultQuantity;
        recipe.batchResultUnit = dto.batchResultUnit;
        recipe.servingSizeQuantity = dto.servingSizeQuantity;
        recipe.servingSizeUnit = dto.servingSizeUnit;
        recipe.salesPrice =
            dto.salesPrice === null ? null : dto.salesPrice.toString();
        recipe.category =
            dto.categoryId === null
                ? null
                : manager.create(RecipeCategory, { id: dto.categoryId });
        recipe.subCategory =
            dto.subCategoryId === null
                ? null
                : manager.create(RecipeSubCategory, { id: dto.subCategoryId });
    }

    private async syncIngredients(
        manager: EntityManager,
        recipe: Recipe,
        current: RecipeIngredient[],
        rows: RecipeIngredientRowDto[],
    ): Promise<void> {
        await syncChildren(manager, {
            childClass: RecipeIngredient,
            parent: recipe,
            relation: 'ingredients',
            current,
            rows,
            create: (row) => buildRecipeIngredient(manager, recipe, row),
            update: (ingredient, row) =>
                applyRecipeIngredientFields(manager, ingredient, row),
        });
    }

    protected applySearch(
        query: SelectQueryBuilder<Recipe>,
        search: string,
    ): void {
        query
            .leftJoin('entity.ingredients', 'ingredient')
            .leftJoin('ingredient.ingredientInventoryItem', 'inventoryItem')
            .leftJoin('ingredient.ingredientRecipe', 'subRecipe')
            .andWhere(
                `
            LOWER(entity.name) LIKE :search
            OR LOWER(inventoryItem.name) LIKE :search
            OR LOWER(subRecipe.name) LIKE :search
        `,
                { search: `%${search.toLowerCase()}%` },
            );
    }

    protected applyFilters(
        query: SelectQueryBuilder<Recipe>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.category && filters.category.length > 0) {
            query.andWhere('entity.category IN (:...categories)', {
                categories: filters.category,
            });
        }
        if (filters.subCategory && filters.subCategory.length > 0) {
            query.andWhere('entity.subCategory IN (:...subCategories)', {
                subCategories: filters.subCategory,
            });
        }
    }

    protected applySortBy(
        query: SelectQueryBuilder<Recipe>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        } else if (sortBy === 'category') {
            query.leftJoinAndSelect('entity.category', 'category');
            query.orderBy(`category.name`, sortOrder, 'NULLS LAST');
        } else if (sortBy === 'subCategory') {
            query.leftJoinAndSelect('entity.subCategory', 'subCategory');
            query.orderBy(`subCategory.name`, sortOrder, 'NULLS LAST');
        }
    }

    /**
     * `ingredients` is the current set `syncChildren` diffs the rows against.
     * Their sources must be loaded too: `RecipeIngredient` initializes both
     * source relations to `null`, so an ingredient loaded without them would
     * have its FKs nulled when the recipe's cascade saves it.
     */
    protected getUpdateDiffRelations(): string[] {
        return [
            'ingredients',
            'ingredients.ingredientInventoryItem',
            'ingredients.ingredientRecipe',
        ];
    }
}
