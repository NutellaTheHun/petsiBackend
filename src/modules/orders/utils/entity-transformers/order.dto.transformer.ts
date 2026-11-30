import { plainToInstance } from 'class-transformer';
import { OrderResponseDto } from '../../dto/order/order-response.dto';
import { OrderDto } from '../../dto/order/order.dto';
import { Order } from '../../entities/order.entity';
import {
    NO_SQUARE_STATUS,
    OrderSquareStatus,
} from '../../services/order-square-status.service';
import { orderMenuItemToRowDto } from './order-menu-item.dto.transformer';
import {
    recurringOrderScheduleToResponseDto,
    recurringOrderScheduleToDto,
} from './recurring-order-schedule.dto.transformer';

/**
 * The order tree `orderToDto` echoes: what `OrderService.update` loads
 * (`getUpdateDiffRelations`), and what internal writers load before building
 * a request.
 */
export const ORDER_DTO_RELATIONS = [
    'category',
    'orderedItems',
    'orderedItems.menuItem',
    'orderedItems.size',
    'orderedItems.containerOrderMenuItems',
    'orderedItems.containerOrderMenuItems.containedMenuItem',
    'orderedItems.containerOrderMenuItems.containedItemSize',
    'recurrenceSchedule',
];

/**
 * The full DTO echoing the stored order, `version` included, with `merge`
 * on top (it replaces fields, arrays included). Needs the tree
 * `ORDER_DTO_RELATIONS` loads (`orderedItems` with menu item, size and
 * contained items, `category`, `recurrenceSchedule`). Internal callers and
 * specs build full requests through this.
 *
 * Throws when `orderedItems`, `category` or `recurrenceSchedule` isn't
 * loaded: echoing an empty value instead would delete or clear it.
 */
export function orderToDto(
    order: Order,
    merge: Partial<OrderDto> = {},
): OrderDto {
    assertLoaded(order, merge);
    return plainToInstance(OrderDto, {
        recipient: order.recipient,
        fulfillmentDate: order.fulfillmentDate,
        fulfillmentType: order.fulfillmentType,
        fulfillmentContactName: order.fulfillmentContactName ?? null,
        deliveryAddress: order.deliveryAddress ?? null,
        phoneNumber: order.phoneNumber ?? null,
        email: order.email ?? null,
        note: order.note ?? null,
        isFrozen: order.isFrozen,
        status: order.status,
        categoryId: order.category?.id ?? null,
        locationId: order.locationId,
        orderedItems: (order.orderedItems ?? []).map((item) =>
            orderMenuItemToRowDto(item),
        ),
        recurrenceSchedule: order.recurrenceSchedule
            ? recurringOrderScheduleToDto(order.recurrenceSchedule)
            : null,
        occurrenceType: order.occurrenceType ?? null,
        occurrenceState: order.occurrenceState ?? null,
        recurrenceDate: order.recurrenceDate ?? null,
        templateOrderId: order.templateOrderId ?? null,
        version: order.version,
        ...merge,
    });
}

function assertLoaded(order: Order, merge: Partial<OrderDto>): void {
    const missing = [
        order.orderedItems === undefined && !('orderedItems' in merge)
            ? 'orderedItems'
            : null,
        order.category === undefined && !('categoryId' in merge)
            ? 'category'
            : null,
        order.recurrenceSchedule === undefined &&
        !('recurrenceSchedule' in merge)
            ? 'recurrenceSchedule'
            : null,
    ].filter((r) => r !== null);
    if (missing.length) {
        throw new Error(
            `orderToDto: ${missing.join(', ')} must be loaded (or merged)`,
        );
    }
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
