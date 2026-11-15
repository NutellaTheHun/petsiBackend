import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from '../../../../common/base/validator-identity.base.interface';

export interface RecipeSubCategoryValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly name?: string;
    readonly parentCategoryId?: number;
    /**
     * Set for a standalone create or update only. A sub-category nested in a
     * category payload takes the category's business, so has no business
     * rules of its own.
     */
    readonly businessScope?: BusinessScopedIdentity;
}
