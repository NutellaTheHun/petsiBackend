import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from '../../../../common/base/validator-identity.base.interface';
import { RecipeSubCategoryRowDto } from '../../dto/recipe-sub-category/recipe-sub-category-row.dto';

export interface RecipeCategoryValidatorIdentity
    extends ValidatorIdentityBaseInterface, BusinessScopedIdentity {
    readonly name?: string;
    /** The category's stored name on update (undefined on create). */
    readonly currentName?: string;
    /** The incoming sub-category rows, in the order received (undefined: omitted). */
    readonly subCategories?: RecipeSubCategoryRowDto[];
    /** Ids of the category's current sub-categories (empty on create or when omitted). */
    readonly currentSubCategoryIds: number[];
}
