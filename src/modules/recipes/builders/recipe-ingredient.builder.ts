import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { AppUnit } from '../../../common/units';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { Recipe } from '../entities/recipe.entity';

@Injectable()
export class RecipeIngredientBuilder extends BuilderBase<RecipeIngredient> {
    constructor(
        @InjectRepository(Recipe)
        private readonly recipeRepo: Repository<Recipe>,

        @InjectRepository(InventoryItem)
        private readonly itemRepo: Repository<InventoryItem>,

        requestContextService: RequestContextService,
    ) {
        super(
            RecipeIngredient,
            'RecipeIngredientBuilder',
            requestContextService,
        );
    }

    // Seed-time only: ingredients are written through their recipe, so the
    // fluent setters below are the whole API; the DTO hooks are unused.
    protected createEntity(): void {}

    protected updateEntity(): void {}

    public parentRecipeById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.recipeRepo.findOne({ where: { id } }),
            'parentRecipe',
            id,
        );
    }

    public parentRecipeByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.recipeRepo.findOne({ where: { name } }),
            'parentRecipe',
            name,
        );
    }

    public ingredientInventoryItemById(id: number | null): this {
        if (id === null) {
            return this.setPropByVal('ingredientInventoryItem', null);
        }
        return this.setPropById(
            async (id: number) =>
                await this.itemRepo.findOne({ where: { id } }),
            'ingredientInventoryItem',
            id,
        );
    }

    public ingredientInventoryItemByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.itemRepo.findOne({ where: { name } }),
            'ingredientInventoryItem',
            name,
        );
    }

    public ingredientRecipeById(id: number | null): this {
        if (id === null) {
            return this.setPropByVal('ingredientRecipe', null);
        }
        return this.setPropById(
            async (id: number) =>
                await this.recipeRepo.findOne({ where: { id } }),
            'ingredientRecipe',
            id,
        );
    }

    public ingredientRecipeByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.recipeRepo.findOne({ where: { name } }),
            'ingredientRecipe',
            name,
        );
    }

    public quantity(amount: number): this {
        return this.setPropByVal('quantity', amount);
    }

    public unit(value: AppUnit): this {
        return this.setPropByVal('unit', value);
    }
}
