---
module: src/modules/inventory-areas
last_reviewed: 2026-11-30
---

## Overview

This module owns the "physical inventory counting" workflow: `InventoryArea` (a named storage location, e.g. "Walk-in" or "Dry Storage"), `InventoryAreaCount` (one counting event/session tied to an area), and `InventoryAreaItem` (a single counted line — an `InventoryItem` + `InventoryItemSize` + `amount` — nested under a count). The nesting is two levels deep and modeled the same way `orders` models `Order → OrderMenuItem`: `InventoryAreaCount.countedInventoryItems` is a `@OneToMany` to `InventoryAreaItem` with `cascade: true`, and each `InventoryAreaItem` points back via `parentInventoryCount` (`@ManyToOne`, `onDelete: 'CASCADE'`, `orphanedRowAction: 'disable'`). `InventoryArea` itself is flat/non-hierarchical — no parent-area or sub-area concept, just a unique `name` and a `@OneToMany` back-reference to its `inventoryCounts`.

Both `InventoryAreaItem.countedInventoryItem` and `InventoryAreaItem.countedItemSize` are `@ManyToOne` references into the `inventory-items` module. The module wiring (`inventory-areas.module.ts`) imports `InventoryItemsModule` and also registers `InventoryItem`/`InventoryItemSize` directly in its own `TypeOrmModule.forFeature([...])` (plus `InventoryItemPackage`) so its validator and test util can query those repos. The dependency is one-directional at the module-import level (`inventory-areas` imports `inventory-items`, not vice versa); sizes can still be created on the fly while recording a count (`newItemSize`).

Key relationships:
- `InventoryArea 1—* InventoryAreaCount 1—* InventoryAreaItem` (two levels of nested composition, cascaded from their parent, mirroring the `orders` module's `Order → OrderMenuItem` pattern).
- `InventoryAreaItem *—1 InventoryItem` and `InventoryAreaItem *—1 InventoryItemSize`, both from `inventory-items` (cross-module dependency; `InventoryAreasModule` imports `InventoryItemsModule`).
- `InventoryAreaCount *—1 InventoryArea`, `onDelete: 'CASCADE'` (`orphanedRowAction: 'disable'`: the area never writes its counts) — deleting an `InventoryArea` deletes every `InventoryAreaCount` (and transitively every `InventoryAreaItem`) ever recorded for it; there is no soft-delete or archival here.
- `InventoryAreaItem.countedInventoryItem` is `onDelete: 'CASCADE'` (deleting an `InventoryItem` deletes every `InventoryAreaItem` row that counted it), but `countedItemSize` is `onDelete: 'RESTRICT'`: a counted size can't be deleted, and removing one from its item is `IN_USE` (see `src/modules/inventory-items/CLAUDE.md`).
- `InventoryArea.name` is unique across the whole table (`@Unique(['name'])`), enforced in code via `InventoryAreaValidator.validateRequest` calling `enforceUnique` (`ALREADY_EXISTS` on `name`), not just the DB constraint.

## Enforced Patterns

- **Full-entity PUT and versioning** (`src/common/base/CLAUDE.md` → "Optimistic versioning"). `InventoryArea` and `InventoryAreaCount` each have one DTO for `POST` and `PUT`: `InventoryAreaDto` `{ name, version? }` and `InventoryAreaCountDto` `{ inventoryAreaId, countedInventoryItems, version? }`. Every field is required. `version` is required on `PUT` (stale → 409 `VERSION_CONFLICT`) and ignored on create. Both roots carry `@EntityVersionColumn()`: create returns version 1 and every update bumps it, an echo or a count-items-only change included. `inventoryAreaToDto` and `inventoryAreaCountToDto` (which needs `inventoryArea`, `countedInventoryItems.countedInventoryItem` and `.countedItemSize` loaded) are the entity-to-DTO functions; specs build full requests through them.
- **Count items follow the parent → child write contract** (`src/common/base/CLAUDE.md`). `countedInventoryItems` is a required `InventoryAreaItemRowDto[]` and the full set: a row without `id` creates, a row with `id` updates, a missing row is deleted and `[]` deletes all. A missing array is 400 `INVALID_REQUEST`. `InventoryAreaCountService` syncs it with `syncChildren` against the stored items (`getUpdateDiffRelations`).
- **A count row's size is exactly one of `countedItemSizeId` or `newItemSize`** (both or neither is `INCONSISTENT_STATE` on `['countedItemSizeId', 'newItemSize']` at the row's index). `newItemSize` (`NewInventoryItemSizeDto`) is create-only and validated by `validateInventoryItemSizeFields`, with errors under the row's `newItemSize` entry (no index; logged path `countedInventoryItems[i].newItemSize`).
- **Inline sizes dedupe within one write**: same item + package + unit + measure amount share one size, and a match with an existing size of the item reuses it (lowest id). A new size is `manager.save`d once inside the transaction, not through the `countedItemSize` cascade, because TypeORM's cascade inserts a shared unsaved entity once per referencing row.
- **A count write that creates a size bumps that inventory item's version** (`InventoryItemService.incrementVersion`, in the count's transaction, once per item per write) **and after commit calls `InventoryItemService.invalidateCache(itemIds)`** (`afterCreateCommitted`/`afterUpdateCommitted`), which drops the item's `findOne` keys and that module's lists.
- **Count items are read-only on their own routes**: `InventoryAreaItemService` extends `ReadServiceBase`, and `InventoryAreaItemController` extends `ReadControllerBase` with caching off (`POST`/`PUT`/`DELETE` → 404). `parentInventoryCount` has `orphanedRowAction: 'disable'`.
- **Inventory areas, counts and count items are global (the one store).** `InventoryAreaService`/`InventoryAreaCountService` extend plain `ServiceBase` and `InventoryAreaItemService` plain `ReadServiceBase`; none carries a `locationId` or business column, and the create routes have no `@LocationScope`. A count's `inventoryAreaId` must be an existing area (`REFERENCE_NOT_FOUND` on `inventoryArea`); an update may move it to any other area.
- **No same-business edge on counts.** `InventoryAreaCountValidator.loadContext` loads only the DTO's area. Each row's `countedInventoryItem` is an existence check. A `newItemSize` is a size of the counted item, so its package is checked against the counted item's business (`validateInventoryItemSizeFields`, existence only when the item doesn't resolve) until inventory items lose `businessId`. Row `id`s are checked against `ctx.stored.countedInventoryItems`.
- **Test fixtures.** `seedAreas(P)`/`seedCounts(P)`/`seedItemCounts(P)` take only the prefix. Area names are unique table-wide, so the legacy fixed-name `init*TestDatabase` areas (`AREA_A`…) exist once per database.

## Gotchas

2026-10-17 — `InventoryAreaItemComposer`'s nested `countedItemSize` `id` path was assumed to load any size; HTTP can't reach it (the DTO is create-only), and it now only updates the item's current `countedItemSize` — to switch sizes, use `countedItemSizeId`.

2026-11-22 — `initInventoryAreaItemCountTestDatabase` registered its cleanup before seeding its dependencies, so LIFO cleanup deleted sizes before count rows; it only worked while the size FK cascaded — a test-util `init*` must register its own cleanup after initializing its dependencies.

2026-11-22 — Assumed TypeORM's ManyToOne cascade inserts one unsaved entity once when several rows reference it; it inserted it once per row — inline count sizes are now saved explicitly once per write.
