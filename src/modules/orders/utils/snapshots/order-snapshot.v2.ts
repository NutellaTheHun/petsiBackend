import { Order } from '../../entities/order.entity';
import {
    OrderContainerItemSnapshotV1,
    OrderMenuItemSnapshotLineV1,
    orderToSnapshotV1,
    OrderSnapshotV1,
} from './order-snapshot.v1';

export const ORDER_SNAPSHOT_V2_PAYLOAD_VERSION = 2 as const;

/** A V1 contained item plus its row id. */
export interface OrderContainerItemSnapshotV2 extends OrderContainerItemSnapshotV1 {
    id: number;
}

/** A V1 order item plus its row id, with its contained items' ids. */
export interface OrderMenuItemSnapshotLineV2 extends Omit<
    OrderMenuItemSnapshotLineV1,
    'containerItems'
> {
    id: number;
    containerItems: OrderContainerItemSnapshotV2[];
}

/**
 * V1 with row ids on `orderedItems` and their `containerItems` (both sorted
 * by id), which `diffSnapshots` needs to count added, removed and updated
 * items. Revert ignores the ids (it rebuilds the rows), so applying a V2
 * snapshot is applying it as V1.
 */
export interface OrderSnapshotV2 extends Omit<
    OrderSnapshotV1,
    'payloadVersion' | 'orderedItems'
> {
    payloadVersion: typeof ORDER_SNAPSHOT_V2_PAYLOAD_VERSION;
    orderedItems: OrderMenuItemSnapshotLineV2[];
}

export function isOrderSnapshotV2(v: unknown): v is OrderSnapshotV2 {
    return (
        typeof v === 'object' &&
        v !== null &&
        (v as OrderSnapshotV2).payloadVersion ===
            ORDER_SNAPSHOT_V2_PAYLOAD_VERSION
    );
}

/**
 * Needs `category`, `orderedItems` (with `menuItem`, `size` and
 * `containerOrderMenuItems` with their menu item and size) and
 * `recurrenceSchedule` loaded (`OrderService.getUpdateDiffRelations`).
 */
export function orderToSnapshotV2(order: Order): OrderSnapshotV2 {
    const v1 = orderToSnapshotV1(order);
    return {
        ...v1,
        payloadVersion: ORDER_SNAPSHOT_V2_PAYLOAD_VERSION,
        orderedItems: (order.orderedItems ?? [])
            .map((line) => ({
                id: line.id,
                menuItemId: line.menuItem.id,
                sizeId: line.size?.id ?? null,
                quantity: line.quantity,
                containerItems: (line.containerOrderMenuItems ?? [])
                    .map((c) => ({
                        id: c.id,
                        containedMenuItemId: c.containedMenuItem.id,
                        containedItemSizeId: c.containedItemSize.id,
                        quantity: Number(c.quantity),
                    }))
                    .sort((a, b) => a.id - b.id),
            }))
            .sort((a, b) => a.id - b.id),
    };
}
