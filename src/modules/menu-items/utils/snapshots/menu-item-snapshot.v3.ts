import { MenuItem } from '../../entities/menu-item.entity';
import { MenuItemContainerLineSnapshotV1 } from './menu-item-snapshot.v1';
import { MenuItemDynamicPropertySnapshotEntry } from './menu-item-snapshot.v2';

export const MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION = 3 as const;

/** A V1 container line plus its row id, so a snapshot diff can match lines by id. */
export interface MenuItemContainerLineSnapshotV3 extends MenuItemContainerLineSnapshotV1 {
    id: number;
}

/** A V2 dynamic property entry plus its value row id. */
export interface MenuItemDynamicPropertySnapshotEntryV3 extends MenuItemDynamicPropertySnapshotEntry {
    id: number;
}

/**
 * V2 with row ids on `containerItems` and `dynamicProperties`, which
 * `diffSnapshots` needs to count added, removed and updated rows. Revert
 * ignores the ids (it rebuilds the rows), so applying a V3 snapshot is
 * applying it as V2.
 */
export interface MenuItemSnapshotV3 {
    payloadVersion: typeof MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION;
    name: string;
    type: string;
    categoryId: number | null;
    sizeIds: number[];
    variableMaxAmount: number | null;
    containerItems: MenuItemContainerLineSnapshotV3[];
    dynamicProperties: MenuItemDynamicPropertySnapshotEntryV3[];
}

export function isMenuItemSnapshotV3(v: unknown): v is MenuItemSnapshotV3 {
    return (
        typeof v === 'object' &&
        v !== null &&
        (v as MenuItemSnapshotV3).payloadVersion ===
            MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION
    );
}

/**
 * Needs `category`, `sizes`, `containerMenuItems` (with `containedMenuItem`,
 * `containedItemSize`, `parentItemSize`) and `dynamicPropertyValues.config`
 * loaded (`MenuItemService.getUpdateDiffRelations`).
 */
export function menuItemToSnapshotV3(entity: MenuItem): MenuItemSnapshotV3 {
    return {
        payloadVersion: MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION,
        name: entity.name,
        type: entity.type,
        categoryId: entity.category?.id ?? null,
        sizeIds: (entity.sizes ?? []).map((s) => s.id).sort((a, b) => a - b),
        variableMaxAmount: entity.variableMaxAmount ?? null,
        containerItems: (entity.containerMenuItems ?? [])
            .map((c) => ({
                id: c.id,
                containedMenuItemId: c.containedMenuItem.id,
                containedItemSizeId: c.containedItemSize.id,
                parentItemSizeId: c.parentItemSize.id,
                quantity: Number(c.quantity),
            }))
            .sort((a, b) => a.id - b.id),
        dynamicProperties: (entity.dynamicPropertyValues ?? [])
            .map((dpv) => ({
                id: dpv.id,
                configId: dpv.config.id,
                valueText: dpv.valueText,
                valueEntityId: dpv.valueEntityId ?? null,
            }))
            .sort((a, b) => a.id - b.id),
    };
}
