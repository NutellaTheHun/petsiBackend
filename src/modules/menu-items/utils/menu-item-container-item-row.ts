import { EntityManager, Repository } from 'typeorm';
import { ValidatorIdentityBaseInterface } from '../../../common/base/validator-identity.base.interface';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItemContainerItemRowDto } from '../dto/menu-item-container-item/menu-item-container-item-row.dto';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';
import { MENU_ITEM_TYPES } from './menu-item-type';

/**
 * Builds a new container line of `menuItem` from a full row, without saving
 * it. It has no business column (it takes the menu item's) and is persisted
 * through the menu item's `containerMenuItems` cascade.
 */
export function buildMenuItemContainerItem(
    manager: EntityManager,
    menuItem: MenuItem,
    row: MenuItemContainerItemRowDto,
): MenuItemContainerItem {
    const line = manager.create(MenuItemContainerItem, {
        parentMenuItem: { id: menuItem.id },
    });
    applyMenuItemContainerItemFields(manager, line, row);
    return line;
}

/** Applies a full row to an existing container line, without saving it. */
export function applyMenuItemContainerItemFields(
    manager: EntityManager,
    line: MenuItemContainerItem,
    row: MenuItemContainerItemRowDto,
): void {
    line.parentItemSize = manager.create(MenuItemSize, {
        id: row.parentItemSizeId,
    });
    line.containedMenuItem = manager.create(MenuItem, {
        id: row.containedMenuItemId,
    });
    line.containedItemSize = manager.create(MenuItemSize, {
        id: row.containedItemSizeId,
    });
    line.quantity = row.quantity;
}

const helper = new ValidatorHelper<
    MenuItemContainerItem,
    ValidatorIdentityBaseInterface
>();

export interface ValidateMenuItemContainerItemRowArgs {
    /** The parent's array field holding the row (`containerMenuItems`). */
    field: string;
    /** The row's position in the incoming array, as received. */
    index: number;
    row: MenuItemContainerItemRowDto;
    /** The current line the row updates, if any (its id goes in the logged path). */
    current?: { id: number };
    /** The menu item's own id on update; a line may not contain it. */
    menuItemId?: number;
    /**
     * The menu item's business: the contained item and size must be in it.
     * With none known only their existence is checked.
     */
    businessId?: number | null;
    /**
     * The menu item's sizes after the write (`sizeIds` if sent, else the
     * stored ones). `parentItemSizeId` must be one of them.
     */
    parentSizeIds: number[];
    /** The menu item's `variableMaxAmount` after the write, if any. */
    variableMaxAmount?: number | null;
    menuItemRepo: Repository<MenuItem>;
    menuItemSizeRepo: Repository<MenuItemSize>;
    /** The parent's error map; failures are added as the row's child entry. */
    errorMap: ValidationErrorMap;
}

/**
 * Validates one container line row's own fields and reports failures on the
 * row's index under `field`:
 * - the contained item and size are in the menu item's business
 *   (`REFERENCE_NOT_FOUND`, like a missing one);
 * - the contained item is a single, not a container (`INVALID_REFERENCE` on
 *   `type`), and isn't the menu item itself (`INCONSISTENT_STATE` on
 *   `containedMenuItem`);
 * - the contained size is one of the contained item's sizes, and the parent
 *   size one of the menu item's (`INVALID_REFERENCE`);
 * - `quantity` is positive, and equals `variableMaxAmount` when that is set
 *   (`OUT_OF_RANGE`).
 *
 * Ownership of a row `id` and in-array duplicates are the parent's checks.
 */
export async function validateMenuItemContainerItemRow(
    args: ValidateMenuItemContainerItemRowArgs,
): Promise<void> {
    const { row } = args;
    const errors = ValidationErrorMap.forRow(args.index, args.current?.id);

    if (args.businessId != null) {
        await helper.enforceSameBusiness(
            args.businessId,
            [
                {
                    field: 'containedMenuItem',
                    repo: args.menuItemRepo,
                    id: row.containedMenuItemId,
                },
                {
                    field: 'containedItemSize',
                    repo: args.menuItemSizeRepo,
                    id: row.containedItemSizeId,
                },
            ],
            errors,
        );
    } else {
        await helper.enforceExists(
            row.containedMenuItemId,
            args.menuItemRepo,
            'containedMenuItem',
            errors,
        );
        await helper.enforceExists(
            row.containedItemSizeId,
            args.menuItemSizeRepo,
            'containedItemSize',
            errors,
        );
    }

    if (
        args.menuItemId !== undefined &&
        row.containedMenuItemId === args.menuItemId
    ) {
        errors.addError('INCONSISTENT_STATE', undefined, ['containedMenuItem']);
    }

    await helper.enforcePropertyState(
        row.containedMenuItemId,
        'type',
        MENU_ITEM_TYPES.SINGLE,
        args.menuItemRepo,
        errors,
    );

    await helper.enforceValidSize(
        row.containedItemSizeId,
        row.containedMenuItemId,
        args.menuItemRepo,
        'sizes',
        'containedItemSize',
        errors,
    );

    if (!args.parentSizeIds.includes(row.parentItemSizeId)) {
        errors.addError('INVALID_REFERENCE', undefined, ['parentItemSize'], {
            value: row.parentItemSizeId,
        });
    }

    helper.enforcePositive(row.quantity, 'quantity', errors);
    if (
        args.variableMaxAmount != null &&
        row.quantity > 0 &&
        row.quantity !== args.variableMaxAmount
    ) {
        errors.addError('OUT_OF_RANGE', undefined, ['quantity']);
    }

    if (!errors.isEmpty()) {
        args.errorMap.addChild(args.field, errors);
    }
}

/**
 * Two container line rows collide on the same container size, contained item
 * and contained size (the table's unique key), whatever their quantities.
 */
export function menuItemContainerItemKey(
    row: MenuItemContainerItemRowDto,
): string | undefined {
    if (
        row.parentItemSizeId == null ||
        row.containedMenuItemId == null ||
        row.containedItemSizeId == null
    ) {
        return undefined;
    }
    return `${row.parentItemSizeId}:${row.containedMenuItemId}:${row.containedItemSizeId}`;
}
