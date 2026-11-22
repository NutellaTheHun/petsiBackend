import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe } from '../entities/recipe.entity';

@Injectable()
export class RecipeSubCategoryBuilder extends BuilderBase<RecipeSubCategory> {
    constructor(
        @InjectRepository(RecipeCategory)
        private readonly categoryRepo: Repository<RecipeCategory>,

        @InjectRepository(Recipe)
        private readonly recipeRepo: Repository<Recipe>,

        requestContextService: RequestContextService,
    ) {
        super(
            RecipeSubCategory,
            'RecipeSubCategoryBuilder',
            requestContextService,
        );
    }

    // Seed-time only: sub-categories are written through their category, so
    // the fluent setters below are the whole API; the DTO hooks are unused.
    protected createEntity(): void {}

    protected updateEntity(): void {}

    public name(name: string): this {
        return this.setPropByVal('name', name);
    }

    public parentCategoryById(id: number): this {
        return this.setPropById(
            async (id: number) =>
                await this.categoryRepo.findOne({ where: { id } }),
            'parentCategory',
            id,
        );
    }

    public parentCategoryByName(name: string): this {
        return this.setPropByName(
            async (name: string) =>
                await this.categoryRepo.findOne({ where: { name } }),
            'parentCategory',
            name,
        );
    }

    public recipesById(ids: number[]): this {
        return this.setPropsByIds(
            async (ids: number[]) =>
                await this.recipeRepo.find({ where: { id: In(ids) } }),
            'recipes',
            ids,
        );
    }
}
