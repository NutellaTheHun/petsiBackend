import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';
import { OrderMenuItemRowDto } from '../../dto/order-menu-item/order-menu-item-row.dto';
import { CurrentOrderMenuItem } from '../../utils/order-item-rows';
import { RecurringOrderScheduleDto } from '../../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { SquareOwnershipViolations } from '../../utils/square-ownership';

export interface OrderValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly locationId?: number;
    /** Stored locationId on update; undefined on create. */
    readonly existingLocationId?: number;
    /** Business of the order's location (stored location on update). */
    readonly businessId?: number;
    readonly recipient: string;
    readonly fulfillmentDate: Date;
    readonly fulfillmentType: string;
    readonly fulfillmentContactName?: string;
    readonly deliveryAddress?: string;
    readonly phoneNumber?: string;
    readonly email?: string;
    readonly note?: string;
    readonly isFrozen?: boolean;
    readonly categoryId?: number;
    /** The incoming rows, the full set, in the order received. */
    readonly orderedItems?: OrderMenuItemRowDto[];
    /** The order's current items (update with `orderedItems` sent); `[]` otherwise. */
    readonly currentOrderedItems: CurrentOrderMenuItem[];
    readonly isCreate: boolean;
    /** The incoming schedule: an object is the full schedule, `null` removes it. */
    readonly recurrenceSchedule?: RecurringOrderScheduleDto | null;
    readonly occurrenceType?: string | null;
    readonly occurrenceState?: string | null;
    readonly recurrenceDate?: Date | null;
    readonly templateOrderId?: number | null;
    /** Staff changes to a Square-linked order's Square-owned data (update only). */
    readonly squareOwnershipViolations?: SquareOwnershipViolations;
}
