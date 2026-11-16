import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';

export interface OrderContainerItemValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly containedMenuItemId?: number;
    readonly containedItemSizeId?: number;
    readonly quantity?: number;
    readonly parentOrderMenuItemId?: number;
    /** Business of the order's location, set by `OrderMenuItemValidator` when nested. */
    readonly businessId?: number;

    readonly containedMenuItemType?: string;
}
