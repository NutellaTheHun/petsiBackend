import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';
import { InventoryAreaItemRowDto } from '../../dto/inventory-area-item/inventory-area-item-row.dto';

export interface InventoryAreaCountValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly inventoryAreaId?: number;
    /** True when validating a create (no persisted count yet). */
    readonly isCreate: boolean;
    /** The incoming rows, in the order received; undefined = unchanged. */
    readonly countedInventoryItems?: InventoryAreaItemRowDto[];
    /** Ids of the count's current count items (empty on create). */
    readonly currentItemIds: number[];
    /**
     * Business of the count's location: the DTO area's location, else the
     * stored count's location. Undefined when neither resolves.
     */
    readonly businessId?: number;
}
