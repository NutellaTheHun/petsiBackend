---
module: src/modules/inventory-items
last_reviewed: 2026-11-29
---

## Overview

This module owns the inventory catalog: `InventoryItem` is the root entity, with four supporting lookup/child entities: `InventoryItemCategory`, `InventoryItemVendor`, `InventoryItemPackage`, and `InventoryItemSize`. Each gets its own controller/service (and, except the read-only `InventoryItemSize`, a validator), wired together in `inventory-items.module.ts`.

An `InventoryItem` has a `name` (unique within its business), an optional `category` (`ManyToOne`, `onDelete: 'SET NULL'`), an optional `vendor` (same), and a `OneToMany` collection of `InventoryItemSize` (`cascade: true`). An `InventoryItemSize` is the join of an item to a physical form: it pairs an `InventoryItemPackage` ("box", "bag", "can"), a unit symbol (`AppUnit`, validated against `UNITS` from `src/common/units`), a `measureAmount`, and an optional `cost` (decimal string, `@Check("cost" >= 0)`). `InventoryItemCategory`, `InventoryItemVendor`, and `InventoryItemPackage` are otherwise plain lookup tables with no other fields: global lookups (no business column, names unique across the table).

**Business partitioning.** Only the item has a non-null `businessId` (restrict FK to `Business`). All five services extend plain `ServiceBase` (constant cache scope), so an item read spans businesses unless the caller sends the `businessId` filter. On the item `businessId` is required on both create and update (one full DTO): an echoed value passes and a different one is `IMMUTABLE_FIELD` (`enforceBusinessScope`), and item names are unique per business (`@Unique(['businessId', 'name'])`). Vendor, package and category are named lookups (`NamedLookupService`, one DTO each, versioned) with no business: names unique across the table, and their list routes ignore `?businessId=`. `InventoryItemSize` is a child row with **no business column**: it belongs to its item's business.

References (category, vendor and package are global lookups, so these are existence checks, `REFERENCE_NOT_FOUND`):
- `InventoryItemValidator` checks that `category`, `vendor` (when non-null) and each size row's `package` exist.
- A count row's `newItemSize` (`inventory-areas`) gets the same package existence check through `validateInventoryItemSizeFields`.
- A size row `id` that isn't one of this item's sizes (including another business's) is `INVALID_REFERENCE` at the row's index; any row `id` on create is `INCONSISTENT_STATE`.

`InventoryItemTestingUtil` seeds items into its fixed-name fixture business (`getDefaultBusinessId()`) unless a `businessId` is passed (`seedItems(P, businessId)`, `seedSizes(P, businessId)`); `seedVendors(P)`, `seedPackages(P)` and `seedCategories(P)` take no business, so two seeds in one spec need distinct prefixes. Partitioning specs seed their own with `seedBusiness`.

This module is consumed by two other modules directly:
- `recipes`: `RecipeIngredient` has a nullable `ManyToOne` straight to `InventoryItem` (`onDelete: 'CASCADE'`) plus its own independent `quantity`/`unit` columns. Notably, `RecipeIngredient` does **not** reference `InventoryItemSize` at all — there is no DB-level or validator-level check that a recipe ingredient's `unit` is compatible with any of the item's defined `InventoryItemSize.unit`s, and `convertUnit`/`UnitConversionError` (`src/common/units/convert.ts`) currently has zero call sites anywhere under `src/modules` — unit reconciliation for recipe costing is not wired up yet.
- `inventory-areas`: `InventoryAreaItem` references both `InventoryItem` (`countedInventoryItem`) and `InventoryItemSize` (`countedItemSize`). `inventory-areas` creates sizes inline from a count row's `newItemSize` using `buildInventoryItemSize` and `validateInventoryItemSizeFields`, deduped and reused per write (see `src/modules/inventory-areas/CLAUDE.md`).
- `dynamic-properties` does not reference `InventoryItem` or any entity in this module at all — despite the name suggesting generic extensibility, inventory items have no dynamic-property support today.

`InventoryItem` does not participate in `revision-history` — there is no snapshot/change-log usage anywhere in this module, unlike `orders`.

Key relationships:
- `InventoryItem *—1 InventoryItemCategory` (nullable, `SET NULL` on delete) and `InventoryItem *—1 InventoryItemVendor` (nullable, `SET NULL` on delete)
- `InventoryItem 1—* InventoryItemSize` (cascade on the parent side; each `InventoryItemSize` also `ManyToOne InventoryItemPackage`, `onDelete: 'CASCADE'`)
- `RecipeIngredient *—1 InventoryItem` (cross-module; `onDelete: 'CASCADE'` — deleting an `InventoryItem` used as a recipe ingredient deletes the `RecipeIngredient` row, not just nulls it)
- `InventoryAreaItem *—1 InventoryItem` (cross-module; `onDelete: 'CASCADE'`) and `InventoryAreaItem *—1 InventoryItemSize` (cross-module; `onDelete: 'RESTRICT'`: a counted size can't be deleted)

## Enforced Patterns

- **`name` uniqueness is enforced per-entity via `enforceUnique`, not just the DB unique constraint.** `InventoryItemValidator` and the shared `NamedLookupValidator` (category, package, vendor) call it in `validateRequest` (the item scoped by business, the lookups across the table), returning a structured `ALREADY_EXISTS` (400) before any DB constraint would fire. This is an exact-match, case-sensitive comparison — `"Flour"` and `"flour"` both pass as unique.
- **`InventoryItemSize` has an application-level composite-uniqueness rule that the DB schema does not enforce.** On the item, rows colliding on package + unit + measureAmount are `DUPLICATE_ITEMS` with their `indexes`. A count's `newItemSize` matching an existing size of the item reuses that size instead of creating a duplicate (see `src/modules/inventory-areas/CLAUDE.md`).
- **The generic business-filter tests live here:** `inventory-item.service.spec.ts` (`ServiceBase.applyScope`'s `businessId` filter) and `inventory-item.controller.spec.ts` (the `findAll` cache key carries it). Don't repeat them per service.
- **`InventoryItem` is on the full-entity PUT and versioning contract** (the pilot; see `src/common/base/CLAUDE.md` → "Optimistic versioning"). One `InventoryItemDto` serves `POST` and `PUT`. Every top-level field is required: `businessId`, `name`, `categoryId` and `vendorId` (both `@RequiredNullable()`: must be sent, `null` clears), and `sizes`. A missing field is a 400 `INVALID_REQUEST`. `version` is optional on the DTO and required by `ServiceBase.update`: missing is 400 `INVALID_REQUEST` on `version`, and stale is 409 `VERSION_CONFLICT` with the row and its sizes untouched. Create ignores it and starts at 1. Every update bumps it, an echo or a sizes-only change included. Responses carry `version`.
- **Build a full request through `inventoryItemToDto(item, merge?)`** (`utils/entity-transformers/inventory-item.dto.transformer.ts`). It returns the stored item as its DTO, `version` included, with every size as a row. Load `category`, `vendor`, `sizes` and `sizes.package` first. Internal callers and specs never build a partial update by hand.
- **`InventoryItemValidator` uses the context shape** (`validateRequest(dto, { stored })`) and has no identity type. `stored` is the item `ServiceBase.update` loaded with `sizes`. A spec calling `validateDto` on update must pass the loaded item as the third argument. On update, uniqueness uses the stored business, so a rejected `businessId` change reports only `IMMUTABLE_FIELD`.
- **Sizes follow the parent → child write contract** (`src/common/base/CLAUDE.md`). `InventoryItemDto.sizes` is a required `InventoryItemSizeRowDto[]` and is the full set: rows without `id` create, rows with `id` update, missing rows are deleted, and `[]` deletes all. `InventoryItemService` syncs them with `syncChildren` on every update; there is no change detector, so every update saves.
- **A count that creates a size bumps the item's version.** `InventoryAreaCountService` calls `InventoryItemService.incrementVersion(manager, [itemId])` inside the count's transaction, once per item per write (a reused existing size doesn't bump). After commit it calls `InventoryItemService.invalidateCache(itemIds)`, so the item's cached `GET` and the lists return the new version.
- **Sizes are read-only on their own routes.** `InventoryItemSizeService` extends `ReadServiceBase`, and `InventoryItemSizeController` extends `ReadControllerBase` with caching off (`POST`/`PUT`/`DELETE` → 404).
- **Shared size helpers** live in `utils/inventory-item-size-row.ts`: `buildInventoryItemSize`, `applyInventoryItemSizeFields`, `validateInventoryItemSizeFields` (package exists, `measureAmount`/`cost` positive, into a given map), `validateInventoryItemSizeRow` (the same, at the row's index) and `inventoryItemSizeKey` (package|unit|measureAmount, for `enforceNoDuplicateRows`). `NewInventoryItemSizeDto` (`dto/inventory-item-size/new-inventory-item-size.dto.ts`) is the id-less size shape, the base of `InventoryItemSizeRowDto`. Use them on any path that creates a size.
- **A counted size can't be removed.** `InventoryAreaItem.countedItemSize` is `onDelete: 'RESTRICT'`. `InventoryItemValidator` reports a removal as `IN_USE` on `sizes` (size ids), reading `inventory_area_items` by table name. Deleting a whole inventory item still cascades its count rows.
- **All five controllers are locked to `@Roles(ROLE_MANAGER, ROLE_ADMIN)`** — there is no read-only/staff-level access to any inventory-item endpoint, including simple lookups like categories/vendors/packages.
- **`InventoryItem` and its children do not participate in `revision-history`.** Unlike `Order`, there is no snapshot/change-log append on create or update here — deleting or overwriting a size via the full-set rule above is not recoverable through any revert mechanism in this module.

## Gotchas
