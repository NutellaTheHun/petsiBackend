import { plainToInstance } from 'class-transformer';
import { OrderResponseDto } from '../../dto/order/order-response.dto';
import { UpdateOrderDto } from '../../dto/order/update-order.dto';
import { Order } from '../../entities/order.entity';
import {
    NO_SQUARE_STATUS,
    OrderSquareStatus,
} from '../../services/order-square-status.service';
import { orderMenuItemToRowDto } from './order-menu-item.dto.transformer';
import {
    recurringOrderScheduleToResponseDto,
    recurringOrderScheduleToUpdateDto,
} from './recurring-order-schedule.dto.transformer';

/**
 * An update DTO echoing the stored order, with `merge` on top.
 * `orderedItems` is the full set: `merge.orderedItems` (if any) followed by
 * the stored items echoed as rows, so merged rows sit at indexes 0..n-1.
 */
export function orderToUpdateDto(
    order: Order,
    merge: Partial<UpdateOrderDto> = {},
): UpdateOrderDto {
    const echoed = (order.orderedItems ?? []).map((item) =>
        orderMenuItemToRowDto(item),
    );
    const orderedItems = merge.orderedItems
        ? [...merge.orderedItems, ...echoed]
        : echoed;
    const mergedRecurrenceSchedule =
        merge.recurrenceSchedule !== undefined
            ? merge.recurrenceSchedule
            : order.recurrenceSchedule
              ? recurringOrderScheduleToUpdateDto(order.recurrenceSchedule)
              : undefined;

    return plainToInstance(UpdateOrderDto, {
        recipient: order.recipient,
        fulfillmentDate: order.fulfillmentDate,
        fulfillmentType: order.fulfillmentType,
        fulfillmentContactName: order.fulfillmentContactName ?? undefined,
        deliveryAddress: order.deliveryAddress ?? undefined,
        phoneNumber: order.phoneNumber ?? undefined,
        email: order.email ?? undefined,
        note: order.note ?? undefined,
        isFrozen: order.isFrozen ?? undefined,
        status: order.status ?? undefined,
        categoryId: order.category?.id ?? null,
        locationId: order.locationId,
        occurrenceType: order.occurrenceType ?? undefined,
        occurrenceState: order.occurrenceState ?? undefined,
        reccurenceDate: order.recurrenceDate ?? undefined,
        templateOrderId: order.templateOrderId ?? undefined,
        ...merge,
        orderedItems,
        recurrenceSchedule: mergedRecurrenceSchedule,
    });
}

export function orderToResponseDto(
    order: Order,
    square: OrderSquareStatus = NO_SQUARE_STATUS,
): OrderResponseDto {
    return plainToInstance(OrderResponseDto, {
        ...order,
        squareLinked: square.squareLinked,
        squareSource: square.squareSource,
        hasUnresolvedSquareLines: square.unresolvedSquareLines.length > 0,
        unresolvedSquareLines: square.unresolvedSquareLines,
        recurrenceSchedule: order.recurrenceSchedule
            ? recurringOrderScheduleToResponseDto(order.recurrenceSchedule)
            : undefined,
    });
}
