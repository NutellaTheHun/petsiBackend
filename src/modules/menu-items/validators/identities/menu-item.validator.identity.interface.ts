import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from '../../../../common/base/validator-identity.base.interface';
import { MenuItemContainerItemRowDto } from '../../dto/menu-item-container-item/menu-item-container-item-row.dto';

export interface MenuItemValidatorIdentity
    extends ValidatorIdentityBaseInterface, BusinessScopedIdentity {
    readonly name?: string;
    readonly type?: string;
    readonly categoryId?: number | null;
    readonly sizeIds?: number[];
    /** The incoming full set of container line rows, in the order received. */
    readonly containerMenuItems?: MenuItemContainerItemRowDto[];
    readonly variableMaxAmount?: number | null;
    readonly dynamicProperties?: { configId: number; value: string | null }[];
    readonly existingCategoryId?: number | null;
    /** The stored sizes (update), for the parent size check when `sizeIds` is omitted. */
    readonly existingSizeIds?: number[];
    /** The stored `variableMaxAmount` (update), when the dto omits it. */
    readonly existingVariableMaxAmount?: number | null;
    /** Ids of the menu item's current container lines (update with `containerMenuItems`). */
    readonly currentContainerMenuItemIds?: number[];
}
