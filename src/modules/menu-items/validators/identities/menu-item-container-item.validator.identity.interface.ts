import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';

export interface MenuItemContainerItemValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly containedMenuItemId?: number;
    readonly containedItemSizeId?: number;
    readonly quantity?: number;
    readonly parentMenuItemId?: number;
    readonly parentItemSizeId?: number;
    /**
     * The parent menu item's business, which the contained item and size
     * must belong to. Set by `MenuItemValidator` for nested lines; otherwise
     * it is read from `parentMenuItemId` (create) or the stored line's parent
     * (update).
     */
    readonly businessId?: number;
}
