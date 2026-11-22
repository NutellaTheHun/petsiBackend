import { EntityManager } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RecipeSubCategoryRowDto } from '../dto/recipe-sub-category/recipe-sub-category-row.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';

/**
 * Builds a new sub-category of `category` from a full row, without saving
 * it. It takes the category's business and is persisted through the
 * category's `subCategories` cascade.
 */
export function buildRecipeSubCategory(
    manager: EntityManager,
    category: RecipeCategory,
    row: RecipeSubCategoryRowDto,
): RecipeSubCategory {
    const subCategory = manager.create(RecipeSubCategory, {
        parentCategory: { id: category.id },
        businessId: category.businessId,
    });
    applyRecipeSubCategoryFields(subCategory, row);
    return subCategory;
}

/** Applies a full row to an existing sub-category, without saving it. */
export function applyRecipeSubCategoryFields(
    subCategory: RecipeSubCategory,
    row: RecipeSubCategoryRowDto,
): void {
    subCategory.name = row.name;
}

export interface ValidateRecipeSubCategoryRowArgs {
    /** The parent's array field holding the row (`subCategories`). */
    field: string;
    /** The row's position in the incoming array, as received. */
    index: number;
    row: RecipeSubCategoryRowDto;
    /** The current sub-category the row updates, if any (its id goes in the logged path). */
    current?: { id: number };
    /** The category's name after the write (incoming, else current), if known. */
    categoryName?: string;
    /** The parent's error map; failures are added as the row's child entry. */
    errorMap: ValidationErrorMap;
}

/**
 * Validates one sub-category row's own fields and reports failures on the
 * row's index under `field`: the name may not equal the category's own name
 * (`CONFLICTING_VALUES`).
 *
 * Ownership of a row `id` and in-array duplicate names are the parent's
 * checks. Names are unique only within the category, and the incoming array
 * is the full set, so no lookup against stored sub-categories is needed.
 */
export function validateRecipeSubCategoryRow(
    args: ValidateRecipeSubCategoryRowArgs,
): void {
    const errors = ValidationErrorMap.forRow(args.index, args.current?.id);

    if (
        args.categoryName !== undefined &&
        args.row.name === args.categoryName
    ) {
        errors.addError('CONFLICTING_VALUES', undefined, ['name']);
    }

    if (!errors.isEmpty()) {
        args.errorMap.addChild(args.field, errors);
    }
}

/** The key two sub-category rows collide on: the same name. */
export function recipeSubCategoryKey(
    row: RecipeSubCategoryRowDto,
): string | undefined {
    return row.name || undefined;
}
