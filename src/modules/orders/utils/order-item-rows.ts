import { EntityManager, Repository } from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ValidatorIdentityBaseInterface } from '../../../common/base/validator-identity.base.interface';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { OrderContainerItemRowDto } from '../dto/order-container-item/order-container-item-row.dto';
import { OrderMenuItemRowDto } from '../dto/order-menu-item/order-menu-item-row.dto';
import { OrderContainerItem } from '../entities/order-container-item.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order } from '../entities/order.entity';

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/**
 * Syncs `order.orderedItems` to the full set of `rows` (`syncChildren`), and
 * each kept or new item's `containerOrderMenuItems` to its row's contained
 * items. `current` is the order's items from the tree the update loaded,
 * with their contained items (`[]` on create). Nothing is saved: the
 * caller's `manager.save(order)` persists inserts and updates through the
 * two `cascade: true` relations. Items and contained items take the order's
 * location.
 */
export async function syncOrderMenuItems(
    manager: EntityManager,
    order: Order,
    current: OrderMenuItem[],
    rows: OrderMenuItemRowDto[],
): Promise<void> {
    await syncChildren(manager, {
        childClass: OrderMenuItem,
        parent: order,
        relation: 'orderedItems',
        current,
        rows,
        create: async (row) => {
            const item = manager.create(OrderMenuItem, {
                parentOrder: { id: order.id },
                locationId: order.locationId,
            });
            applyOrderMenuItemFields(manager, item, row);
            await syncContainerItems(
                manager,
                item,
                order.locationId,
                [],
                row.containerOrderMenuItems ?? [],
            );
            return item;
        },
        update: async (item, row) => {
            applyOrderMenuItemFields(manager, item, row);
            // omitted leaves the contained items alone
            if (row.containerOrderMenuItems !== undefined) {
                await syncContainerItems(
                    manager,
                    item,
                    order.locationId,
                    item.containerOrderMenuItems ?? [],
                    row.containerOrderMenuItems,
                );
            }
        },
    });
}

async function syncContainerItems(
    manager: EntityManager,
    item: OrderMenuItem,
    locationId: number,
    current: OrderContainerItem[],
    rows: OrderContainerItemRowDto[],
): Promise<void> {
    await syncChildren(manager, {
        childClass: OrderContainerItem,
        parent: item,
        relation: 'containerOrderMenuItems',
        current,
        rows,
        create: (row) => {
            // A new item has no id yet: the one-to-many cascade fills the
            // parent in. (A back-reference to the unsaved item makes TypeORM
            // issue an empty UPDATE.)
            const contained = manager.create(OrderContainerItem, {
                ...(item.id ? { parentOrderMenuItem: { id: item.id } } : {}),
                locationId,
            });
            applyOrderContainerItemFields(manager, contained, row);
            return contained;
        },
        update: (contained, row) =>
            applyOrderContainerItemFields(manager, contained, row),
    });
}

/** Applies a full row's own fields to an order item, without saving it. */
function applyOrderMenuItemFields(
    manager: EntityManager,
    item: OrderMenuItem,
    row: OrderMenuItemRowDto,
): void {
    item.menuItem = manager.create(MenuItem, { id: row.menuItemId });
    item.size = manager.create(MenuItemSize, { id: row.sizeId });
    item.quantity = row.quantity;
}

/** Applies a full row to a contained item, without saving it. */
function applyOrderContainerItemFields(
    manager: EntityManager,
    contained: OrderContainerItem,
    row: OrderContainerItemRowDto,
): void {
    contained.containedMenuItem = manager.create(MenuItem, {
        id: row.containedMenuItemId,
    });
    contained.containedItemSize = manager.create(MenuItemSize, {
        id: row.containedItemSizeId,
    });
    contained.quantity = row.quantity;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** A current order item, for the row `id` checks: its id and its contained items' ids. */
export interface CurrentOrderMenuItem {
    id: number;
    containerItemIds: number[];
}

const itemHelper = new ValidatorHelper<
    OrderMenuItem,
    ValidatorIdentityBaseInterface
>();
const containedHelper = new ValidatorHelper<
    OrderContainerItem,
    ValidatorIdentityBaseInterface
>();

export interface OrderItemRowRepos {
    menuItemRepo: Repository<MenuItem>;
    menuItemSizeRepo: Repository<MenuItemSize>;
    menuItemContainerItemRepo: Repository<MenuItemContainerItem>;
}

export interface ValidateOrderMenuItemRowArgs {
    /** The order's array field holding the row (`orderedItems`). */
    field: string;
    /** The row's position in the incoming array, as received. */
    index: number;
    row: OrderMenuItemRowDto;
    /**
     * The current item the row updates (the parent checked its `id`), or
     * undefined for a new item. Its id goes in the logged path, and its
     * contained items' ids are the ones the row's contained rows may name.
     */
    current?: CurrentOrderMenuItem;
    /**
     * The business of the order's location: the menu item, size, contained
     * items and their sizes must be in it. With none known only their
     * existence is checked.
     */
    businessId?: number | null;
    repos: OrderItemRowRepos;
    /** The order's error map; failures are added as the row's child entry. */
    errorMap: ValidationErrorMap;
}

/**
 * Validates one order item row and its contained item rows, reporting
 * failures on the row's index under `field`, and a contained row's on its
 * index under the row's `containerOrderMenuItems`:
 * - the menu item and size are in the order's business
 *   (`REFERENCE_NOT_FOUND`, like a missing one), the size is one of the menu
 *   item's (`INVALID_REFERENCE`), and `quantity` is positive (`OUT_OF_RANGE`);
 * - contained rows only on a container menu item (`INCONSISTENT_STATE` on
 *   `menuItemType`); on a variable-max container their quantities sum to
 *   `variableMaxAmount` (`OUT_OF_RANGE` on `containerOrderMenuItems`); rows
 *   sharing a contained item and size are `DUPLICATE_ITEMS` with `indexes`;
 * - a contained row's `id`: on a new item `INCONSISTENT_STATE`, and one that
 *   isn't a contained item of this item `INVALID_REFERENCE`;
 * - a contained row's own fields: see `validateOrderContainerItemRow`.
 *
 * The item row's own `id` (ownership, `id` on create) and duplicates across
 * the order's rows are the order's checks.
 */
export async function validateOrderMenuItemRow(
    args: ValidateOrderMenuItemRowArgs,
): Promise<void> {
    const { row, repos } = args;
    const errors = ValidationErrorMap.forRow(args.index, args.current?.id);

    if (args.businessId != null) {
        await itemHelper.enforceSameBusiness(
            args.businessId,
            [
                {
                    field: 'menuItem',
                    repo: repos.menuItemRepo,
                    id: row.menuItemId,
                },
                { field: 'size', repo: repos.menuItemSizeRepo, id: row.sizeId },
            ],
            errors,
        );
    } else {
        await itemHelper.enforceExists(
            row.menuItemId,
            repos.menuItemRepo,
            'menuItem',
            errors,
        );
        await itemHelper.enforceExists(
            row.sizeId,
            repos.menuItemSizeRepo,
            'size',
            errors,
        );
    }

    itemHelper.enforcePositive(row.quantity, 'quantity', errors);

    await itemHelper.enforceValidSize(
        row.sizeId,
        row.menuItemId,
        repos.menuItemRepo,
        'sizes',
        'size',
        errors,
    );

    const containedRows = row.containerOrderMenuItems ?? [];
    if (containedRows.length) {
        const menuItem = await repos.menuItemRepo.findOne({
            where: { id: row.menuItemId },
            select: { id: true, type: true, variableMaxAmount: true },
            loadEagerRelations: false,
        });
        if (menuItem && menuItem.type !== MENU_ITEM_TYPES.CONTAINER) {
            errors.addError('INCONSISTENT_STATE', undefined, ['menuItemType']);
        }

        itemHelper.enforceNoDuplicateRows(
            containedRows,
            (c) =>
                c.containedMenuItemId == null || c.containedItemSizeId == null
                    ? undefined
                    : `${c.containedMenuItemId}:${c.containedItemSizeId}`,
            'containerOrderMenuItems',
            errors,
        );

        const currentIds = new Set(args.current?.containerItemIds ?? []);
        // walk the rows in the order received: errors are keyed by index
        for (const [index, contained] of containedRows.entries()) {
            const ownedId =
                contained.id != null && currentIds.has(contained.id)
                    ? contained.id
                    : undefined;
            const containedErrors = ValidationErrorMap.forRow(
                index,
                contained.id ?? undefined,
            );
            if (contained.id != null && ownedId === undefined) {
                containedErrors.addError(
                    args.current ? 'INVALID_REFERENCE' : 'INCONSISTENT_STATE',
                    undefined,
                    ['id'],
                    { value: contained.id },
                );
            }
            if (menuItem) {
                await validateContainedInContainer(
                    contained,
                    row,
                    repos.menuItemContainerItemRepo,
                    containedErrors,
                );
            }
            await validateOrderContainerItemRow(
                contained,
                args.businessId,
                repos,
                containedErrors,
            );
            if (!containedErrors.isEmpty()) {
                errors.addChild('containerOrderMenuItems', containedErrors);
            }
        }

        if (menuItem?.variableMaxAmount) {
            const total = containedRows.reduce(
                (sum, c) => sum + (c.quantity ?? 0),
                0,
            );
            if (total !== menuItem.variableMaxAmount) {
                errors.addError('OUT_OF_RANGE', undefined, [
                    'containerOrderMenuItems',
                ]);
            }
        }
    }

    if (!errors.isEmpty()) {
        args.errorMap.addChild(args.field, errors);
    }
}

/**
 * The contained item isn't the ordered item itself (`INCONSISTENT_STATE`),
 * and it and its size are one of the menu item's container lines for the
 * ordered size (`INVALID_REFERENCE` on `containedItemSize` when only the size
 * is wrong, else on `containedMenuItem`).
 */
async function validateContainedInContainer(
    contained: OrderContainerItemRowDto,
    row: OrderMenuItemRowDto,
    lineRepo: Repository<MenuItemContainerItem>,
    errors: ValidationErrorMap,
): Promise<void> {
    if (contained.containedMenuItemId === row.menuItemId) {
        errors.addError('INCONSISTENT_STATE', undefined, ['containedMenuItem']);
    }
    const line = await lineRepo.findOne({
        where: {
            containedMenuItem: { id: contained.containedMenuItemId },
            containedItemSize: { id: contained.containedItemSizeId },
            parentMenuItem: { id: row.menuItemId },
            parentItemSize: { id: row.sizeId },
        },
    });
    if (line) return;
    const itemLine = await lineRepo.findOne({
        where: {
            containedMenuItem: { id: contained.containedMenuItemId },
            parentMenuItem: { id: row.menuItemId },
            parentItemSize: { id: row.sizeId },
        },
    });
    if (itemLine) {
        errors.addError('INVALID_REFERENCE', undefined, ['containedItemSize'], {
            value: contained.containedItemSizeId,
        });
    } else {
        errors.addError('INVALID_REFERENCE', undefined, ['containedMenuItem'], {
            value: contained.containedMenuItemId,
        });
    }
}

/**
 * A contained row's own fields: the contained item and size are in the
 * order's business (`REFERENCE_NOT_FOUND`), the contained item is a single
 * (`INCONSISTENT_STATE` on `containedMenuItem`), and `quantity` is positive
 * (`OUT_OF_RANGE`).
 */
async function validateOrderContainerItemRow(
    row: OrderContainerItemRowDto,
    businessId: number | null | undefined,
    repos: OrderItemRowRepos,
    errors: ValidationErrorMap,
): Promise<void> {
    containedHelper.enforcePositive(row.quantity, 'quantity', errors);

    if (businessId != null) {
        await containedHelper.enforceSameBusiness(
            businessId,
            [
                {
                    field: 'containedMenuItem',
                    repo: repos.menuItemRepo,
                    id: row.containedMenuItemId,
                },
                {
                    field: 'containedItemSize',
                    repo: repos.menuItemSizeRepo,
                    id: row.containedItemSizeId,
                },
            ],
            errors,
        );
    } else {
        await containedHelper.enforceExists(
            row.containedItemSizeId,
            repos.menuItemSizeRepo,
            'containedItemSize',
            errors,
        );
        await containedHelper.enforceExists(
            row.containedMenuItemId,
            repos.menuItemRepo,
            'containedMenuItem',
            errors,
        );
    }

    const containedItem = await repos.menuItemRepo.findOne({
        where: { id: row.containedMenuItemId },
        select: { id: true, type: true },
        loadEagerRelations: false,
    });
    if (containedItem && containedItem.type !== MENU_ITEM_TYPES.SINGLE) {
        errors.addError('INCONSISTENT_STATE', undefined, ['containedMenuItem']);
    }
}

/** Two order item rows collide on the same menu item and size. */
export function orderMenuItemKey(row: OrderMenuItemRowDto): string | undefined {
    if (row.menuItemId == null) return undefined;
    return `${row.menuItemId}:${row.sizeId ?? ''}`;
}
