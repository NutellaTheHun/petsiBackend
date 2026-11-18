import { Square } from 'square';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { FulfillmentType } from '../../orders/utils/fulfillment-types';
import {
    SquareModifierSnapshot,
    SquareUnresolvedLineReason,
} from '../entities/square-unresolved-line.entity';
import { SquarePickupHandling } from '../entities/square-location-link.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareRefundSummary } from '../entities/square-order-issue.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';

/** The variation-link fields ingest reads, keyed by Square variation id. */
export type SquareOrderVariationMapping = Pick<
    SquareVariationLink,
    'enabled' | 'menuItemId' | 'menuItemSizeId' | 'modifierMode'
>;

/** The modifier-link fields ingest reads, keyed by Square modifier id. */
export type SquareOrderModifierMapping = Pick<
    SquareModifierLink,
    'enabled' | 'kind' | 'menuItemId' | 'menuItemSizeId'
>;

/** One `MenuItemContainerItem` row of a container menu item. */
export interface SquareContainerDefinitionItem {
    parentSizeId: number;
    menuItemId: number;
    menuItemSizeId: number;
    quantity: number;
}

/** A `CONTAINER` menu item's definition, for every size. */
export interface SquareOrderContainerDefinition {
    /** Null for a fixed container. */
    variableMaxAmount: number | null;
    items: SquareContainerDefinitionItem[];
}

/** The menu item and size staff chose for one ad-hoc line. */
export interface SquareAdHocMapping {
    menuItemId: number;
    menuItemSizeId: number;
}

/** The mappings one line is placed with. */
export interface SquareLineMappingInput {
    variations: ReadonlyMap<string, SquareOrderVariationMapping>;
    modifiers: ReadonlyMap<string, SquareOrderModifierMapping>;
    /** Container menu items by menu item id; other items are absent. */
    containers: ReadonlyMap<number, SquareOrderContainerDefinition>;
    /**
     * Staff's mapping for ad-hoc lines (no catalog id), by line uid. An
     * ad-hoc line without one is unresolved.
     */
    adHocMappings?: ReadonlyMap<string, SquareAdHocMapping>;
}

/**
 * What a Square PICKUP becomes. On first import (and when Square switches
 * between PICKUP and DELIVERY) it is the location link's rule; on later
 * versions, the values frozen on the order link.
 */
export interface SquarePickupConversion {
    pickupHandling: SquarePickupHandling;
    /** The `deliver_to_spot` delivery address; null when there is none. */
    destinationAddress: string | null;
}

export interface SquareOrderMappingInput extends SquareLineMappingInput {
    order: Square.Order;
    /** The location link's IANA timezone; null if Square sent none. */
    timezone: string | null;
    pickup: SquarePickupConversion;
}

/** Why an order is left out of Petsi entirely (no order link is written). */
export type SquareOrderSkipReason =
    | 'missing_id'
    | 'draft'
    | 'cancelled'
    | 'no_pickup_or_delivery';

export interface PlannedContainerItem {
    menuItemId: number;
    menuItemSizeId: number;
    /** Per container. */
    quantity: number;
}

/**
 * One Petsi order item. A `modifier_is_item` Square line can plan several,
 * all with its uid (one per menu item and size).
 */
export interface PlannedSquareLine {
    squareLineUid: string;
    menuItemId: number;
    menuItemSizeId: number;
    quantity: number;
    /** Empty unless the menu item is a container. */
    containerItems: PlannedContainerItem[];
}

export interface PlannedUnresolvedLine {
    squareLineUid: string;
    squareVariationId: string | null;
    squareItemName: string | null;
    squareVariationName: string | null;
    squareModifiers: SquareModifierSnapshot[];
    reason: SquareUnresolvedLineReason;
    quantity: number;
    note: string | null;
}

/** The Square-owned order fields. Category is Petsi-owned and not here. */
export interface PlannedOrderFields {
    fulfillmentType: FulfillmentType;
    fulfillmentDate: Date;
    /** The due day (`YYYY-MM-DD`) in the location's timezone, if known. */
    fulfillmentLocalDate: string | null;
    recipient: string;
    phoneNumber: string | null;
    email: string | null;
    deliveryAddress: string | null;
}

export interface SquareOrderPlan {
    squareOrderId: string;
    /** Square's order version as a decimal string (stored as bigint). */
    squareVersion: string;
    fields: PlannedOrderFields;
    /** A Square PICKUP planned as a delivery to `destinationAddress`. */
    convertedFromPickup: boolean;
    /** The converted pickup's delivery address; null unless converted. */
    destinationAddress: string | null;
    lines: PlannedSquareLine[];
    unresolved: PlannedUnresolvedLine[];
    /** Every line uid in the Square order, placed, unresolved or skipped. */
    squareLineUids: string[];
}

export type SquareOrderMapping =
    | { kind: 'skip'; reason: SquareOrderSkipReason }
    | { kind: 'plan'; plan: SquareOrderPlan };

const IMPORTED_FULFILLMENT_TYPES: ReadonlySet<string> = new Set([
    'PICKUP',
    'DELIVERY',
]);

/**
 * Why an order is out of scope for import at all (checked before any
 * mapping), or null when it's in scope.
 */
export function squareOrderSkipReason(
    order: Square.Order,
): SquareOrderSkipReason | null {
    if (!order.id) {
        return 'missing_id';
    }
    if (order.state === 'DRAFT') {
        return 'draft';
    }
    // Never imported; an imported one is cancelled by ingest instead
    if (isSquareOrderCancelled(order)) {
        return 'cancelled';
    }
    if (!findImportedFulfillment(order)) {
        return 'no_pickup_or_delivery';
    }
    return null;
}

/**
 * Square order → a plan of Petsi order fields, lines and unresolved lines.
 * Pure: everything it needs (variation links, timezone) is passed in.
 * A whole-order problem (no recipient, no due time, a bad quantity) throws a
 * `ValidationException`, like an `OrderService` rejection. A line that can't
 * be placed exactly (including a box that breaks the container rules) is
 * planned as unresolved, never guessed.
 */
export function mapSquareOrder(
    input: SquareOrderMappingInput,
): SquareOrderMapping {
    const { order } = input;
    const skipReason = squareOrderSkipReason(order);
    const fulfillment = findImportedFulfillment(order);
    if (skipReason || !order.id || !fulfillment) {
        return { kind: 'skip', reason: skipReason ?? 'no_pickup_or_delivery' };
    }

    const errors = new ValidationErrorMap(order.id);
    const mapped = mapFulfillmentFields(
        fulfillment,
        input.timezone,
        input.pickup,
        errors,
    );

    const lines: PlannedSquareLine[] = [];
    const unresolved: PlannedUnresolvedLine[] = [];
    const squareLineUids: string[] = [];
    for (const [index, lineItem] of (order.lineItems ?? []).entries()) {
        // Square always sets uids on stored orders; the index keeps a line
        // without one stable within this version.
        const uid = lineItem.uid ?? `index-${index}`;
        squareLineUids.push(uid);
        const quantity = parseSquareQuantity(lineItem.quantity);
        if (quantity == null) {
            errors.addError('OUT_OF_RANGE', [uid], ['lineItems', 'quantity']);
            continue;
        }

        const placement = placeSquareLine(lineItem, uid, quantity, input);
        if (placement.kind === 'skip') {
            continue;
        }
        if (placement.kind === 'invalid_modifier_quantity') {
            errors.addError(
                'OUT_OF_RANGE',
                [uid],
                ['lineItems', 'modifiers', 'quantity'],
            );
            continue;
        }
        if (placement.kind === 'unresolved') {
            unresolved.push(
                toUnresolvedLine(lineItem, uid, quantity, placement.reason),
            );
            continue;
        }
        lines.push(...placement.items);
    }

    if (!errors.isEmpty() || !mapped) {
        throw new ValidationException(errors);
    }
    const { convertedFromPickup, ...fields } = mapped;

    return {
        kind: 'plan',
        plan: {
            squareOrderId: order.id,
            squareVersion: String(order.version ?? 0),
            fields,
            convertedFromPickup,
            destinationAddress: convertedFromPickup
                ? fields.deliveryAddress
                : null,
            lines,
            unresolved,
            squareLineUids,
        },
    };
}

type PlacedItem = Omit<PlannedSquareLine, 'squareLineUid'>;

type ItemPlacement =
    | { kind: 'skip' }
    | { kind: 'invalid_modifier_quantity' }
    | { kind: 'unresolved'; reason: SquareUnresolvedLineReason }
    | { kind: 'placed'; items: PlacedItem[] };

export type SquareLinePlacement =
    | Exclude<ItemPlacement, { kind: 'placed' }>
    | { kind: 'placed'; items: PlannedSquareLine[] };

/**
 * Where one Square line goes: skipped (disabled variation), unresolved, or
 * the Petsi order items it plans. Ingest uses it for every line of an order;
 * pending-line conversion for a line rebuilt from its unresolved row.
 */
export function placeSquareLine(
    lineItem: Square.OrderLineItem,
    uid: string,
    quantity: number,
    input: SquareLineMappingInput,
): SquareLinePlacement {
    const placement = placeLine(lineItem, uid, quantity, input);
    if (placement.kind !== 'placed') {
        return placement;
    }
    return {
        kind: 'placed',
        items: placement.items.map((item) => ({
            squareLineUid: uid,
            ...item,
        })),
    };
}

function placeLine(
    lineItem: Square.OrderLineItem,
    uid: string,
    quantity: number,
    input: SquareLineMappingInput,
): ItemPlacement {
    if (!lineItem.catalogObjectId) {
        const adHoc = input.adHocMappings?.get(uid);
        return adHoc
            ? placeSingle(adHoc, quantity, input.containers)
            : { kind: 'unresolved', reason: 'ad_hoc' };
    }
    const link = input.variations.get(lineItem.catalogObjectId);
    if (link && !link.enabled) {
        return { kind: 'skip' };
    }
    if (!link) {
        return { kind: 'unresolved', reason: 'unmapped_variation' };
    }
    // The modifiers are the products; the variation needn't be mapped.
    if (link.modifierMode === 'modifier_is_item') {
        return placeModifierItems(lineItem, quantity, input.modifiers);
    }
    if (link.menuItemId == null || link.menuItemSizeId == null) {
        return { kind: 'unresolved', reason: 'unmapped_variation' };
    }
    const container = input.containers.get(link.menuItemId);
    if (link.modifierMode === 'container_contents') {
        return placeContainerContents(
            lineItem,
            quantity,
            {
                menuItemId: link.menuItemId,
                menuItemSizeId: link.menuItemSizeId,
            },
            container,
            input.modifiers,
        );
    }
    return placeSingle(
        { menuItemId: link.menuItemId, menuItemSizeId: link.menuItemSizeId },
        quantity,
        input.containers,
    );
}

/** One order item, quantity = line quantity (`modifierMode = none`). */
function placeSingle(
    mapping: SquareAdHocMapping,
    quantity: number,
    containers: ReadonlyMap<number, SquareOrderContainerDefinition>,
): ItemPlacement {
    const container = containers.get(mapping.menuItemId);
    // A variable box without chosen contents would be a wrong box
    if (container && container.variableMaxAmount != null) {
        return { kind: 'unresolved', reason: 'container_invalid' };
    }
    return {
        kind: 'placed',
        items: [
            {
                ...mapping,
                quantity,
                // Neither the order composers nor the validator fill a fixed
                // container, and an empty one passes validation.
                containerItems: container
                    ? fixedContents(container, mapping.menuItemSizeId)
                    : [],
            },
        ],
    };
}

/** `modifier_is_item`: one order item per mapped item-modifier. */
function placeModifierItems(
    lineItem: Square.OrderLineItem,
    quantity: number,
    modifiers: ReadonlyMap<string, SquareOrderModifierMapping>,
): ItemPlacement {
    const chosen = resolveModifierItems(lineItem, modifiers);
    if (chosen.kind !== 'resolved') {
        return chosen;
    }
    // Only ignored modifiers (or none): never import a flavorless line
    if (!chosen.items.length) {
        return { kind: 'unresolved', reason: 'unmapped_modifier' };
    }
    return {
        kind: 'placed',
        items: chosen.items.map((item) => ({
            ...item,
            quantity: item.quantity * quantity,
            containerItems: [],
        })),
    };
}

/**
 * `container_contents`: one box per unit of the line, filled from the
 * item-modifiers. The contents must pass the rules `OrderMenuItemValidator`
 * enforces (no duplicates, which merging guarantees; a total equal to the
 * box's maximum; only items the box allows for its size), or the line is
 * unresolved: a wrong box is never imported.
 */
function placeContainerContents(
    lineItem: Square.OrderLineItem,
    quantity: number,
    box: { menuItemId: number; menuItemSizeId: number },
    container: SquareOrderContainerDefinition | undefined,
    modifiers: ReadonlyMap<string, SquareOrderModifierMapping>,
): ItemPlacement {
    const chosen = resolveModifierItems(lineItem, modifiers);
    if (chosen.kind !== 'resolved') {
        return chosen;
    }
    if (!container || container.variableMaxAmount == null) {
        return { kind: 'unresolved', reason: 'container_invalid' };
    }
    const allowed = new Set(
        container.items
            .filter((item) => item.parentSizeId === box.menuItemSizeId)
            .map((item) => itemKey(item.menuItemId, item.menuItemSizeId)),
    );
    const total = chosen.items.reduce((sum, item) => sum + item.quantity, 0);
    const allAllowed = chosen.items.every((item) =>
        allowed.has(itemKey(item.menuItemId, item.menuItemSizeId)),
    );
    if (total !== container.variableMaxAmount || !allAllowed) {
        return { kind: 'unresolved', reason: 'container_invalid' };
    }
    return {
        kind: 'placed',
        items: [{ ...box, quantity, containerItems: chosen.items }],
    };
}

/** A fixed container's defined contents for one size. */
function fixedContents(
    container: SquareOrderContainerDefinition,
    parentSizeId: number,
): PlannedContainerItem[] {
    return container.items
        .filter((item) => item.parentSizeId === parentSizeId)
        .map(({ menuItemId, menuItemSizeId, quantity }) => ({
            menuItemId,
            menuItemSizeId,
            quantity,
        }));
}

type ModifierItems =
    | { kind: 'invalid_modifier_quantity' }
    | { kind: 'unresolved'; reason: 'unmapped_modifier' }
    | { kind: 'resolved'; items: PlannedContainerItem[] };

/**
 * The line's item-modifiers merged by menu item and size, with quantities
 * per unit of the line. Ignored and disabled modifiers are left out; one
 * that is unmapped (or has no catalog id) leaves the line unresolved.
 */
function resolveModifierItems(
    lineItem: Square.OrderLineItem,
    modifiers: ReadonlyMap<string, SquareOrderModifierMapping>,
): ModifierItems {
    const merged = new Map<string, PlannedContainerItem>();
    for (const modifier of lineItem.modifiers ?? []) {
        const link = modifier.catalogObjectId
            ? modifiers.get(modifier.catalogObjectId)
            : undefined;
        if (link && (!link.enabled || link.kind === 'ignore')) {
            continue;
        }
        if (!link || link.menuItemId == null || link.menuItemSizeId == null) {
            return { kind: 'unresolved', reason: 'unmapped_modifier' };
        }
        // Modifier quantity defaults to 1 per unit of the line.
        const quantity = parseSquareQuantity(modifier.quantity ?? '1');
        if (quantity == null) {
            return { kind: 'invalid_modifier_quantity' };
        }
        const key = itemKey(link.menuItemId, link.menuItemSizeId);
        const existing = merged.get(key);
        if (existing) {
            existing.quantity += quantity;
        } else {
            merged.set(key, {
                menuItemId: link.menuItemId,
                menuItemSizeId: link.menuItemSizeId,
                quantity,
            });
        }
    }
    return { kind: 'resolved', items: [...merged.values()] };
}

function itemKey(menuItemId: number, menuItemSizeId: number): string {
    return `${menuItemId}:${menuItemSizeId}`;
}

function toUnresolvedLine(
    lineItem: Square.OrderLineItem,
    uid: string,
    quantity: number,
    reason: SquareUnresolvedLineReason,
): PlannedUnresolvedLine {
    return {
        squareLineUid: uid,
        squareVariationId: lineItem.catalogObjectId ?? null,
        squareItemName: lineItem.name ?? null,
        squareVariationName: lineItem.variationName ?? null,
        squareModifiers: (lineItem.modifiers ?? []).map((m) => ({
            squareModifierId: m.catalogObjectId ?? null,
            name: m.name ?? null,
            // Modifier quantity defaults to 1 per unit of the line.
            quantity: parseSquareQuantity(m.quantity ?? '1') ?? 1,
        })),
        reason,
        quantity,
        note: lineItem.note ?? null,
    };
}

/**
 * Whether a Square PICKUP with this fulfillment becomes a Petsi delivery to
 * the pickup spot. A Square DELIVERY never converts, whatever the rule.
 */
export function convertsPickup(
    fulfillment: Square.Fulfillment,
    pickup: Pick<SquarePickupConversion, 'pickupHandling'>,
): boolean {
    return (
        fulfillment.type === 'PICKUP' &&
        pickup.pickupHandling === 'deliver_to_spot'
    );
}

/**
 * Fields from the first pickup/delivery fulfillment. Adds `MISSING_PROPERTY`
 * errors and returns null when Square left out the recipient or due time,
 * or a converted pickup has no destination; nothing is invented.
 *
 * A converted pickup is a delivery to the destination, due at the pickup
 * time (no lead time), still for the customer: their name and contact stay,
 * and the pickup recipient's own address is ignored.
 */
function mapFulfillmentFields(
    fulfillment: Square.Fulfillment,
    timezone: string | null,
    pickup: SquarePickupConversion,
    errors: ValidationErrorMap,
): (PlannedOrderFields & { convertedFromPickup: boolean }) | null {
    const isDelivery = fulfillment.type === 'DELIVERY';
    const converted = convertsPickup(fulfillment, pickup);
    const details = isDelivery
        ? fulfillment.deliveryDetails
        : fulfillment.pickupDetails;
    const dueAt = fulfillmentDueAt(fulfillment);
    const recipient = details?.recipient;

    const recipientName = recipient?.displayName?.trim();
    if (!recipientName) {
        errors.addError('MISSING_PROPERTY', undefined, ['recipient']);
    }
    const fulfillmentDate = dueAt ? new Date(dueAt) : null;
    if (!fulfillmentDate || Number.isNaN(fulfillmentDate.getTime())) {
        errors.addError('MISSING_PROPERTY', undefined, ['fulfillmentDate']);
    }
    const destination = pickup.destinationAddress?.trim() || null;
    if (converted && !destination) {
        errors.addError('MISSING_PROPERTY', undefined, ['deliveryAddress']);
    }
    if (!recipientName || !fulfillmentDate || (converted && !destination)) {
        return null;
    }

    return {
        fulfillmentType: isDelivery || converted ? 'delivery' : 'pickup',
        fulfillmentDate,
        fulfillmentLocalDate: localDate(fulfillmentDate, timezone),
        recipient: recipientName,
        phoneNumber: recipient?.phoneNumber ?? null,
        email: recipient?.emailAddress ?? null,
        deliveryAddress: converted
            ? destination
            : joinAddress(recipient?.address),
        convertedFromPickup: converted,
    };
}

const ENDED_FULFILLMENT_STATES: ReadonlySet<string> = new Set([
    'CANCELED',
    'FAILED',
]);

function importedFulfillments(order: Square.Order): Square.Fulfillment[] {
    return (order.fulfillments ?? []).filter(
        (f) => f.type != null && IMPORTED_FULFILLMENT_TYPES.has(f.type),
    );
}

function isEnded(fulfillment: Square.Fulfillment): boolean {
    return (
        fulfillment.state != null &&
        ENDED_FULFILLMENT_STATES.has(fulfillment.state)
    );
}

/**
 * The pickup or delivery fulfillment an order is imported by: the first one
 * that isn't cancelled or failed, else the first one.
 */
export function findImportedFulfillment(
    order: Square.Order,
): Square.Fulfillment | undefined {
    const fulfillments = importedFulfillments(order);
    return fulfillments.find((f) => !isEnded(f)) ?? fulfillments[0];
}

/**
 * Square cancelled the order: its state is `CANCELED`, or it has pickup or
 * delivery fulfillments and every one is `CANCELED` or `FAILED`. Progress
 * states (`PREPARED`, `COMPLETED`, …) never count.
 */
export function isSquareOrderCancelled(order: Square.Order): boolean {
    if (order.state === 'CANCELED') {
        return true;
    }
    const fulfillments = importedFulfillments(order);
    return fulfillments.length > 0 && fulfillments.every(isEnded);
}

/**
 * The order's returns as a refund summary (line uids, quantities, the
 * returned amount), or null when nothing was returned. Never reads tenders
 * or refunds' payment data.
 */
export function squareRefundSummary(
    order: Square.Order,
): SquareRefundSummary | null {
    const returns = order.returns ?? [];
    if (!returns.length) {
        return null;
    }
    const total = order.returnAmounts?.totalMoney;
    return {
        returnUids: returns
            .map((r) => r.uid)
            .filter((uid): uid is string => !!uid)
            .sort(),
        lines: returns.flatMap((r) =>
            (r.returnLineItems ?? []).map((item) => ({
                squareLineUid: item.sourceLineItemUid ?? null,
                quantity: item.quantity,
            })),
        ),
        returnedAmount:
            total?.amount != null
                ? {
                      amount: total.amount.toString(),
                      currency: total.currency ?? null,
                  }
                : null,
    };
}

/** The fulfillment's due time (RFC 3339), if Square sent one. */
export function fulfillmentDueAt(
    fulfillment: Square.Fulfillment,
): string | null {
    return (
        (fulfillment.type === 'DELIVERY'
            ? fulfillment.deliveryDetails?.deliverAt
            : fulfillment.pickupDetails?.pickupAt) ?? null
    );
}

/** Address lines, locality and postal code, joined with `, `; null if empty. */
export function joinAddress(
    address: Square.Address | undefined,
): string | null {
    const parts = [
        address?.addressLine1,
        address?.addressLine2,
        address?.locality,
        address?.postalCode,
    ]
        .map((part) => part?.trim())
        .filter((part): part is string => !!part);
    return parts.length ? parts.join(', ') : null;
}

/**
 * Square quantities are decimal strings. Returns the positive integer they
 * hold (`"3"`, `"3.00"`), or null for anything else.
 */
export function parseSquareQuantity(
    quantity: string | null | undefined,
): number | null {
    const match = /^\s*(\d+)(?:\.0*)?\s*$/.exec(quantity ?? '');
    if (!match) {
        return null;
    }
    const value = Number(match[1]);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** The calendar day of `date` in `timezone` as `YYYY-MM-DD`, or null. */
export function localDate(date: Date, timezone: string | null): string | null {
    if (!timezone) {
        return null;
    }
    try {
        // en-CA formats as YYYY-MM-DD
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: timezone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(date);
    } catch {
        return null;
    }
}
