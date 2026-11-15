import { AppUnit } from '../../../../common/units';
import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';

export interface InventoryItemSizeValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly inventoryItemId?: number;
    /**
     * The parent item's business, which the package must belong to. Set by
     * `InventoryItemValidator` for nested sizes; otherwise it is read from
     * `inventoryItemId`.
     */
    readonly businessId?: number;
    readonly packageId?: number;
    readonly unit?: AppUnit;
    readonly measureAmount?: number;
    readonly cost?: number;
}
