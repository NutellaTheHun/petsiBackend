import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ServiceBase } from '../../../common/base/service.base';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RecipeIngredientRowDto } from '../dto/recipe-ingredient/recipe-ingredient-row.dto';
import { CreateRecipeDto } from '../dto/recipe/create-recipe.dto';
import { UpdateRecipeDto } from '../dto/recipe/update-recipe-dto';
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
        dto: CreateRecipeDto,
        manager: EntityManager,
    ): Promise<Recipe> {
        const result = manager.create(Recipe, {
            name: dto.name,
            businessId: dto.businessId,

            isIngredient: dto.isIngredient,

            producedMenuItem: dto.producedMenuItemId
                ? { id: dto.producedMenuItemId }
                : null,

            batchResultQuantity: dto.batchResultQuantity
                ? dto.batchResultQuantity
                : null,

            batchResultUnit: dto.batchResultUnit ?? null,

            servingSizeQuantity: dto.servingSizeQuantity
                ? dto.servingSizeQuantity
                : null,

            servingSizeUnit: dto.servingSizeUnit ?? null,

            salesPrice: dto.salesPrice ? dto.salesPrice.toString() : null,

            category: dto.categoryId ? { id: dto.categoryId } : null,

            subCategory: dto.subCategoryId ? { id: dto.subCategoryId } : null,
        });

        // Saved first: ingredients built against an unsaved recipe (which
        // also lists them) make TypeORM issue an empty UPDATE.
        const savedResult = await manager.save(result);
        await this.syncIngredients(
            manager,
            savedResult,
            [],
            dto.ingredients ?? [],
        );
        return await manager.save(savedResult);
    }

    protected async updateEntity(
        dto: UpdateRecipeDto,
        manager: EntityManager,
        entity: Recipe,
    ): Promise<void> {
        if (dto.batchResultUnit !== undefined) {
            entity.batchResultUnit = dto.batchResultUnit ?? null;
        }

        if (dto.batchResultQuantity !== undefined) {
            if (dto.batchResultQuantity === null) {
                entity.batchResultQuantity = null;
            } else {
                entity.batchResultQuantity = dto.batchResultQuantity;
            }
        }

        if (dto.categoryId !== undefined) {
            if (dto.categoryId === null) {
                entity.category = null;
            } else {
                entity.category = manager.create(RecipeCategory, {
                    id: dto.categoryId,
                });

                if (dto.subCategoryId === undefined) {
                    entity.subCategory = null;
                }
            }
        }

        if (dto.isIngredient !== undefined) {
            entity.isIngredient = dto.isIngredient;
        }

        if (dto.producedMenuItemId !== undefined) {
            if (dto.producedMenuItemId === null) {
                entity.producedMenuItem = null;
                // TODO: clear sales price?
            } else {
                entity.producedMenuItem = manager.create(MenuItem, {
                    id: dto.producedMenuItemId,
                });
            }
        }

        if (dto.name !== undefined) {
            entity.name = dto.name;
        }

        if (dto.salesPrice !== undefined) {
            if (dto.salesPrice === null) {
                entity.salesPrice = null;
            } else {
                entity.salesPrice = dto.salesPrice.toString();
            }
        }

        if (dto.servingSizeUnit !== undefined) {
            entity.servingSizeUnit = dto.servingSizeUnit ?? null;
        }

        if (dto.servingSizeQuantity !== undefined) {
            if (dto.servingSizeQuantity === null) {
                entity.servingSizeQuantity = null;
            } else {
                entity.servingSizeQuantity = dto.servingSizeQuantity;
            }
        }

        if (dto.subCategoryId !== undefined) {
            if (dto.subCategoryId === null) {
                entity.subCategory = null;
            } else {
                entity.subCategory = manager.create(RecipeSubCategory, {
                    id: dto.subCategoryId,
                });
            }
        }

        // A present array is the full set; omitted leaves the ingredients alone.
        if (dto.ingredients !== undefined) {
            await this.syncIngredients(
                manager,
                entity,
                entity.ingredients ?? [],
                dto.ingredients,
            );
        }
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
