import { plainToInstance } from 'class-transformer';
import { RecipeSubCategoryRowDto } from '../../dto/recipe-sub-category/recipe-sub-category-row.dto';
import { RecipeSubCategory } from '../../entities/recipe-sub-category.entity';

/** A row echoing an existing sub-category. `merge` replaces fields. */
export function recipeSubCategoryToRowDto(
    recipeSubCategory: RecipeSubCategory,
    merge: Partial<RecipeSubCategoryRowDto> = {},
): RecipeSubCategoryRowDto {
    return plainToInstance(RecipeSubCategoryRowDto, {
        id: recipeSubCategory.id,
        name: recipeSubCategory.name,
        ...merge,
    });
}
