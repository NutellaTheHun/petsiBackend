import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from '../../../../common/base/validator-identity.base.interface';
import { InventoryItemSizeRowDto } from '../../dto/inventory-item-size/inventory-item-size-row.dto';
import { InventoryItemSize } from '../../entities/inventory-item-size.entity';

export interface InventoryItemValidatorIdentity
    extends ValidatorIdentityBaseInterface, BusinessScopedIdentity {
    readonly name?: string;
    readonly categoryId?: number;
    readonly vendorId?: number;
    /** The incoming size rows, in the order received; undefined = sizes unchanged. */
    readonly sizes?: InventoryItemSizeRowDto[];
    /** The item's current sizes (ids only); `[]` on create. */
    readonly currentSizes?: Pick<InventoryItemSize, 'id'>[];
}
