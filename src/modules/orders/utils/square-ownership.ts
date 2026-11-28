import { OrderContainerItemRowDto } from '../dto/order-container-item/order-container-item-row.dto';
import { UpdateOrderDto } from '../dto/order/update-order.dto';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order } from '../entities/order.entity';

/**
 * Order fields Square owns while the order is linked. `note` and
 * `fulfillmentContactName` stay Petsi's: ingest never writes them.
 */
export const SQUARE_OWNED_ORDER_FIELDS = [
    'recipient',
    'fulfillmentDate',
    'fulfillmentType',
    'phoneNumber',
    'email',
    'deliveryAddress',
] as const;

export interface SquareOwnershipViolations {
    /** Square-owned order fields the update changes. */
    fields: string[];
    /** Square-derived items the update leaves out (removes). */
    removedLineIds: number[];
    /**
     * Square-derived items the update changes, with the changed fields and
     * the index of the row that changes them in `orderedItems`.
     */
    changedLines: { id: number; index: number; fields: string[] }[];
}

/** `undefined` means "not sent": unchanged. */
function changed(next: unknown, current: unknown): boolean {
    if (next === undefined) return false;
    if (next instanceof Date || current instanceof Date) {
        const a = next == null ? null : new Date(next as Date).getTime();
        const b = current == null ? null : new Date(current as Date).getTime();
        return a !== b;
    }
    return (next ?? null) !== (current ?? null);
}

function containerContentsChanged(
    next: OrderContainerItemRowDto[],
    current: OrderMenuItem,
): boolean {
    const currentById = new Map(
        (current.containerOrderMenuItems ?? []).map((item) => [item.id, item]),
    );
    if (next.length !== currentById.size) return true;
    return next.some((item) => {
        // a row without id adds a contained item
        if (item.id == null) return true;
        const existing = currentById.get(item.id);
        return (
            !existing ||
            changed(item.containedMenuItemId, existing.containedMenuItem.id) ||
            changed(item.containedItemSizeId, existing.containedItemSize.id) ||
            changed(item.quantity, existing.quantity)
        );
    });
}

/**
 * What a staff update changes of a Square-linked order's Square-owned data:
 * the fields in `SQUARE_OWNED_ORDER_FIELDS`, and the Square-derived items
 * (`squareLineIds`) with their container contents. Values equal to the
 * current ones are not changes, so a full DTO echoing the order passes.
 *
 * @param current the order with `orderedItems` (menu item, size and
 * container contents with their menu item and size) loaded.
 */
export function squareOwnershipViolations(
    current: Order,
    squareLineIds: ReadonlySet<number>,
    dto: Pick<
        UpdateOrderDto,
        (typeof SQUARE_OWNED_ORDER_FIELDS)[number] | 'orderedItems'
    >,
): SquareOwnershipViolations {
    const fields = SQUARE_OWNED_ORDER_FIELDS.filter((field) =>
        changed(dto[field], current[field]),
    );

    const removedLineIds: number[] = [];
    const changedLines: SquareOwnershipViolations['changedLines'] = [];
    if (dto.orderedItems !== undefined) {
        // rows with an id, by id; a row without one is a new (staff) item
        const sentById = new Map(
            dto.orderedItems.flatMap((item, index) =>
                item.id == null ? [] : [[item.id, { item, index }] as const],
            ),
        );
        for (const existing of current.orderedItems ?? []) {
            if (!squareLineIds.has(existing.id)) continue;
            const match = sentById.get(existing.id);
            if (!match) {
                removedLineIds.push(existing.id);
                continue;
            }
            const sent = match.item;
            const lineFields: string[] = [];
            if (changed(sent.menuItemId, existing.menuItem.id)) {
                lineFields.push('menuItemId');
            }
            if (changed(sent.sizeId, existing.size?.id)) {
                lineFields.push('sizeId');
            }
            if (changed(sent.quantity, existing.quantity)) {
                lineFields.push('quantity');
            }
            if (
                sent.containerOrderMenuItems !== undefined &&
                containerContentsChanged(sent.containerOrderMenuItems, existing)
            ) {
                lineFields.push('containerOrderMenuItems');
            }
            if (lineFields.length) {
                changedLines.push({
                    id: existing.id,
                    index: match.index,
                    fields: lineFields,
                });
            }
        }
    }

    return { fields, removedLineIds, changedLines };
}
