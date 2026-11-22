---
module: src/modules/inventory-items
last_reviewed: 2026-11-22
---

## Overview

This module owns the inventory catalog: `InventoryItem` is the root entity, with four supporting lookup/child entities: `InventoryItemCategory`, `InventoryItemVendor`, `InventoryItemPackage`, and `InventoryItemSize`. Each gets its own controller/service/validator/builder/change-detector, wired together in `inventory-items.module.ts`.

An `InventoryItem` has a `name` (unique within its business), an optional `category` (`ManyToOne`, `onDelete: 'SET NULL'`), an optional `vendor` (same), and a `OneToMany` collection of `InventoryItemSize` (`cascade: true`). An `InventoryItemSize` is the join of an item to a physical form: it pairs an `InventoryItemPackage` ("box", "bag", "can"), a unit symbol (`AppUnit`, validated against `UNITS` from `src/common/units`), a `measureAmount`, and an optional `cost` (decimal string, `@Check("cost" >= 0)`). `InventoryItemCategory`, `InventoryItemVendor`, and `InventoryItemPackage` are otherwise plain lookup tables with no other fields, each belonging to one `Business`.

**Business partitioning.** Item, vendor, package and category each have a non-null `businessId` (restrict FK to `Business`). All five services extend plain `ServiceBase` (constant cache scope), so a catalog read spans businesses unless the caller sends the `businessId` filter. `businessId` is required on each root's create DTO, is absent from its update DTO, and can't change: a value sent on update is `IMMUTABLE_FIELD` (`enforceBusinessScope`). Names are unique per business (`@Unique(['businessId', 'name'])`). `InventoryItemSize` is a child row with **no business column**: it belongs to its item's business.

Same-business edges (`helper.enforceSameBusiness`, `REFERENCE_NOT_FOUND` on a missing or foreign row):
- `InventoryItemValidator` checks `category` and `vendor` against the item's business in one call, then passes that business to `validateInventoryItemSizeRow` for each size row.
- `InventoryItemSizeValidator` (inventory counts only, until stage 2) checks the size's `package` against that business. Without one from a parent, it reads the business from `inventoryItemId` (standalone DTOs, and sizes created on the fly from `inventory-areas`). With no business known, it only checks that the package exists.
- A size row `id` that isn't one of this item's sizes (including another business's) is `INVALID_REFERENCE` at the row's index; any row `id` on create is `INCONSISTENT_STATE`.

`InventoryItemTestingUtil` seeds into its fixed-name fixture business (`getDefaultBusinessId()`) unless a `businessId` is passed (`seedVendors(P, businessId)`, `seedItems(P, businessId)`, `seedSizes(P, businessId)`, ...). Partitioning specs seed their own with `seedBusiness`.

This module is consumed by two other modules directly:
- `recipes`: `RecipeIngredient` has a nullable `ManyToOne` straight to `InventoryItem` (`onDelete: 'CASCADE'`) plus its own independent `quantity`/`unit` columns. Notably, `RecipeIngredient` does **not** reference `InventoryItemSize` at all — there is no DB-level or validator-level check that a recipe ingredient's `unit` is compatible with any of the item's defined `InventoryItemSize.unit`s, and `convertUnit`/`UnitConversionError` (`src/common/units/convert.ts`) currently has zero call sites anywhere under `src/modules` — unit reconciliation for recipe costing is not wired up yet.
- `inventory-areas`: `InventoryAreaItem` references both `InventoryItem` (`countedInventoryItem`) and `InventoryItemSize` (`countedItemSize`, `cascade: true`). This module reuses `InventoryItemSizeComposer` directly, so a brand-new `InventoryItemSize` can be created on the fly while recording an inventory count, without going through this module's own endpoints. `InventoryAreaItemValidator` also cross-validates via `enforceValidSize`, which loads the item's `sizes` relation and rejects a size id that doesn't belong to that item.
- `dynamic-properties` does not reference `InventoryItem` or any entity in this module at all — despite the name suggesting generic extensibility, inventory items have no dynamic-property support today.

`InventoryItem` does not participate in `revision-history` — there is no snapshot/change-log usage anywhere in this module, unlike `orders`.

Key relationships:
- `InventoryItem *—1 InventoryItemCategory` (nullable, `SET NULL` on delete) and `InventoryItem *—1 InventoryItemVendor` (nullable, `SET NULL` on delete)
- `InventoryItem 1—* InventoryItemSize` (cascade on the parent side; each `InventoryItemSize` also `ManyToOne InventoryItemPackage`, `onDelete: 'CASCADE'`)
- `RecipeIngredient *—1 InventoryItem` (cross-module; `onDelete: 'CASCADE'` — deleting an `InventoryItem` used as a recipe ingredient deletes the `RecipeIngredient` row, not just nulls it)
- `InventoryAreaItem *—1 InventoryItem` (cross-module; `onDelete: 'CASCADE'`) and `InventoryAreaItem *—1 InventoryItemSize` (cross-module; `onDelete: 'RESTRICT'`: a counted size can't be deleted)

## Enforced Patterns

- **`name` uniqueness is enforced per-entity via `enforceUnique`, not just the DB unique constraint.** `InventoryItemValidator`, `InventoryItemCategoryValidator`, `InventoryItemPackageValidator` and `InventoryItemVendorValidator` all call it, scoped by business, in `validateIdentity`, returning a structured `ALREADY_EXISTS` (400) before any DB constraint would fire. This is an exact-match, case-sensitive comparison — `"Flour"` and `"flour"` both pass as unique.
- **`InventoryItemSize` has an application-level composite-uniqueness rule that the DB schema does not enforce.** On the item, rows colliding on package + unit + measureAmount are `DUPLICATE_ITEMS` with their `indexes`. For inventory counts (until stage 2), `InventoryItemSizeValidator.validateIdentity` manually queries for an existing size with the same `unit` + `package.id` + `inventoryItem.id` + `measureAmount` and adds `ALREADY_EXISTS` (tagged `['unit', 'package', 'measureAmount']`) if found with a different id — you cannot create two sizes for the same item that are "10 lb in a Box" twice, but "10 lb in a Box" and "10 lb in a Bag" can coexist.
- **Sizes follow the parent → child write contract** (`src/common/base/CLAUDE.md`). `CreateInventoryItemDto`/`UpdateInventoryItemDto.sizes` are `InventoryItemSizeRowDto[]`: present = full set, `[]` deletes all, omitted (update) = unchanged. `InventoryItemService` syncs them with `syncChildren`; there is no change detector, so every update saves.
- **Sizes are read-only on their own routes.** `InventoryItemSizeService` extends `ReadServiceBase`, and `InventoryItemSizeController` extends `ReadControllerBase` with caching off (`POST`/`PUT`/`DELETE` → 404).
- **Shared size helpers** live in `utils/inventory-item-size-row.ts`: `buildInventoryItemSize`, `applyInventoryItemSizeFields`, `validateInventoryItemSizeRow` (package same-business, `measureAmount`/`cost` positive, at the row's index) and `inventoryItemSizeKey` (package|unit|measureAmount, for `enforceNoDuplicateRows`). Use them on any path that creates a size.
- **A counted size can't be removed.** `InventoryAreaItem.countedItemSize` is `onDelete: 'RESTRICT'`. `InventoryItemValidator` reports a removal as `IN_USE` on `sizes` (size ids), reading `inventory_area_items` by table name. Deleting a whole inventory item still cascades its count rows.
- **Transitional:** `InventoryItemSizeComposer`, `InventoryItemSizeValidator`, the nested size DTOs and the old create/update size DTOs remain only for inventory counts (`inventory-areas`) until stage 2.
- **Builders exist for every entity in this module but are effectively dead in production code paths.** Services use composers for create/update, not builders — the only consumer of the builders is the test-data seeding util. Don't assume `InventoryItemBuilder.build()` is on the live create/update path.
- **All five controllers are locked to `@Roles(ROLE_MANAGER, ROLE_ADMIN)`** — there is no read-only/staff-level access to any inventory-item endpoint, including simple lookups like categories/vendors/packages.
- **`InventoryItem` and its children do not participate in `revision-history`.** Unlike `Order`, there is no snapshot/change-log append on create or update here — deleting or overwriting a size via the full-set rule above is not recoverable through any revert mechanism in this module.

## Gotchas
