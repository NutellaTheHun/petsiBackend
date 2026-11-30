import { plainToInstance } from 'class-transformer';
import { RecipeCategoryDto } from '../../dto/recipe-category/recipe-category.dto';
import { RecipeCategory } from '../../entities/recipe-category.entity';
import { recipeSubCategoryToRowDto } from './recipe-sub-category.dto.transformer';

/**
 * The full DTO echoing the category, `version` included, with its
 * sub-categories (which must be loaded) as the full set of rows. `merge`
 * replaces fields, including the whole `subCategories` array. Internal
 * callers and specs build full requests through this.
 */
export function recipeCategoryToDto(
    recipeCategory: RecipeCategory,
    merge: Partial<RecipeCategoryDto> = {},
): RecipeCategoryDto {
    return plainToInstance(RecipeCategoryDto, {
        businessId: recipeCategory.businessId,
        name: recipeCategory.name,
        subCategories: recipeCategory.subCategories.map((s) =>
            recipeSubCategoryToRowDto(s),
        ),
        version: recipeCategory.version,
        ...merge,
    });
}
