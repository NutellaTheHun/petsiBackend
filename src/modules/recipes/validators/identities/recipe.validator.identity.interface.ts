import { AppUnit } from '../../../../common/units';
import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from '../../../../common/base/validator-identity.base.interface';
import { RecipeIngredientRowDto } from '../../dto/recipe-ingredient/recipe-ingredient-row.dto';

export interface RecipeValidatorIdentity
    extends ValidatorIdentityBaseInterface, BusinessScopedIdentity {
    readonly name?: string;
    readonly producedMenuItemId?: number;
    readonly batchResultQuantity?: number;
    readonly batchResultUnit?: AppUnit | null;
    readonly servingSizeQuantity?: number;
    readonly servingSizeUnit?: AppUnit | null;
    readonly salesPrice?: number;
    readonly isIngredient?: boolean;
    readonly categoryId?: number;
    readonly subCategoryId?: number;
    /** The incoming ingredient rows, in the order received (undefined: omitted). */
    readonly ingredients?: RecipeIngredientRowDto[];
    /** Ids of the recipe's current ingredients (empty on create or when omitted). */
    readonly currentIngredientIds: number[];
}
