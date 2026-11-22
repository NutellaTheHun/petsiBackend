import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BuilderBase } from '../../../common/base/builder.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateRecipeCategoryDto } from '../dto/recipe-category/create-recipe-category.dto';
import { UpdateRecipeCategoryDto } from '../dto/recipe-category/update-recipe-category.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { Recipe } from '../entities/recipe.entity';

/**
 * Seed-time builder. Sub-categories are seeded with `RecipeSubCategoryBuilder`
 * (the service writes them from `subCategories` rows).
 */
@Injectable()
export class RecipeCategoryBuilder extends BuilderBase<RecipeCategory> {
    constructor(
        @InjectRepository(Recipe)
        private readonly recipeRepo: Repository<Recipe>,

        requestContextService: RequestContextService,
    ) {
        super(RecipeCategory, 'RecipeCategoryBuilder', requestContextService);
    }

    protected createEntity(dto: CreateRecipeCategoryDto): void {
        if (dto.name !== undefined) {
            this.name(dto.name);
        }
    }

    protected updateEntity(dto: UpdateRecipeCategoryDto): void {
        if (dto.name !== undefined) {
            this.name(dto.name);
        }
    }

    public name(name: string): this {
        return this.setPropByVal('name', name);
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
