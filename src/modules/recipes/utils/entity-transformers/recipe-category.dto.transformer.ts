import { plainToInstance } from 'class-transformer';
import { UpdateRecipeCategoryDto } from '../../dto/recipe-category/update-recipe-category.dto';
import { RecipeCategory } from '../../entities/recipe-category.entity';
import { recipeSubCategoryToRowDto } from './recipe-sub-category.dto.transformer';

/**
 * An update echoing the category, with its sub-categories (which must be
 * loaded) as the full set of rows. `merge` replaces fields, including the
 * whole `subCategories` array.
 */
export function recipeCategoryToUpdateDto(
    recipeCategory: RecipeCategory,
    merge: Partial<UpdateRecipeCategoryDto> = {},
): UpdateRecipeCategoryDto {
    return plainToInstance(UpdateRecipeCategoryDto, {
        name: recipeCategory.name,
        subCategories: (recipeCategory.subCategories ?? []).map((s) =>
            recipeSubCategoryToRowDto(s),
        ),
        ...merge,
    });
}
