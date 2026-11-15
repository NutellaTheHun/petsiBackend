---
module: src/modules/orders
last_reviewed: 2026-07-04
---

## Overview

This module owns `Order` and everything nested under it: `OrderCategory` (simple lookup, one-to-many with `Order`), `OrderMenuItem` (a line item — a `MenuItem` + `MenuItemSize` + quantity on an order), `OrderContainerItem` (when an ordered `MenuItem` is itself a container, e.g. "Box of 6 Scones," the contained items are expressed here, one level below `OrderMenuItem`), and `RecurringOrderSchedule` (a one-to-one companion holding the RRULE string for orders that repeat).

`Order` doubles as both a normal order and a recurrence *template*. Two fields distinguish the two: `occurrenceType` (`TEMPLATE` | `OCCURRENCE`) and `occurrenceState` (`GENERATED` | `MODIFIED` | `CANCELLED`, only meaningful on occurrences). A template holds a `recurrenceSchedule` (RRULE); `OrderRecurrenceService` reads that schedule and materializes concrete `OCCURRENCE` orders up to a rolling 45-day horizon (`RECURRENCE_HORIZON_DAYS` in `services/order-recurrence.service.ts`), stamping each occurrence with `templateOrderId` pointing back at the template and a `recurrenceDate` for idempotent regeneration. Regeneration runs hourly via `@Cron(CronExpression.EVERY_HOUR)` and also inline after template create/update (`materializeTemplateOnCreate`, `handleTemplateOrderUpdate`), so occurrences reflect template edits without waiting for the next cron tick.

`Order.status` (`ACTIVE` | `CANCELLED`, `utils/order-statuses.ts`) is a general order status, separate from the recurrence-only `occurrenceState`. New orders, including generated occurrences, default to `ACTIVE`. It is part of `OrderSnapshotV1` as an optional field; reverting to a snapshot without it sets the order to `ACTIVE`.

`Order` also participates in `revision-history` (see `src/modules/revision-history/CLAUDE.md` once it exists): every create/update appends a versioned JSONB snapshot (`utils/snapshots/order-snapshot.v1.ts`) plus a change log, and `OrderService.revertToRevision` can restore a prior snapshot wholesale (replacing all ordered items and the recurrence schedule) before re-persisting.

Key relationships:
- `Order 1—* OrderMenuItem 1—* OrderContainerItem` (two levels of nested composition, both `cascade`d from their parent)
- `Order 1—1 RecurringOrderSchedule` (nullable, cascade)
- `Order *—1 OrderCategory` (nullable, `SET NULL` on delete)
- `OrderCategory *—1 Business` (non-null `businessId`, `RESTRICT` on delete)
- `OrderMenuItem`/`OrderContainerItem` both reference `MenuItem`/`MenuItemSize` from `src/modules/menu-items` (cross-module dependency — this module imports `MenuItemsModule`)

## Enforced Patterns

- **Template/occurrence invariants are enforced in `OrderValidator`, not just convention.** A DTO with `templateOrderId` set must have `occurrenceType: OCCURRENCE` and a non-empty `occurrenceState`; a DTO with `recurrenceSchedule` set must have `occurrenceType: TEMPLATE` and a null/undefined `occurrenceState`. Any code path that creates/updates an `Order` bypassing `OrderValidator` (e.g. `OrderRecurrenceService.cloneTemplateToOccurence`) must keep these invariants consistent by hand — it does not re-run validation.
- **`OrderService.updateEntity` silently promotes `GENERATED` occurrences to `MODIFIED`** (`promoteGeneratedOccurrenceToModifiedIfNeeded`) whenever an occurrence is edited directly, so the recurrence cron won't blow away a user's manual edit on the next regeneration pass (`removeFutureGeneratedOrders` only deletes occurrences still in state `GENERATED`).
- **Every `Order` mutation must go through `runAfterOrderPersist`** after `manager.save(entity)` in `updateEntity` — this is what triggers `OrderRecurrenceService.handleTemplateOrderUpdate` when the edited order is a template. Skipping it means template edits (dates, items) never propagate to already-generated occurrences.
- **Change detection on `Order` is nested three levels deep and returns whole-array replacement, not per-item patches.** `OrderChangeDetector.detectOrderedItems`/`detectRecurringSchedule` return `undefined` (no-op) only when every nested child is a no-op too; if anything changed, added, or removed, the *entire* incoming array/object is passed through as the patch. Nested composers (`OrderMenuItemComposer`, `OrderContainerItemComposer`, `RecurringOrderScheduleComposer`) therefore always receive full nested DTOs on a real change, never a sparse diff — do not assume `updateEntity` sees only the changed nested item.
- **Snapshot payloads (`OrderSnapshotV1`) are versioned and validated at read time** (`isOrderSnapshotV1`) before a revert is applied — `revertToRevision` throws `BadRequestException` rather than trusting old/foreign-shaped JSONB blindly. Adding a field to `Order` that should survive revert requires updating the snapshot shape, `orderToSnapshotV1`, and `applyOrderSnapshotV1` together, not just the entity.
- **`OrderController` overrides `create`/`update`/`findAll`/`findOne` to return `OrderResponseDto` instead of the raw entity** (`orderToResponseDto`), because `RecurringOrderSchedule` doesn't map directly to its DTO shape. The plain-entity versions of these methods are kept on the controller body only "for reference" and are dead code — don't wire routes to them.
- **`fulfillmentType: 'delivery'` requires `deliveryAddress` and `phoneNumber`** (`enforceConditionalRequired` in `OrderValidator`) — a delivery order missing either is rejected before it reaches the DB.
- **`Order`/`OrderMenuItem`/`OrderContainerItem`/`RecurringOrderSchedule` are all `LocationScopedServiceBase`.** `Order` stamps `tenantId`/`locationId` from `this.getTenantId()`/`dto.locationId` in `createEntity`; every nested composer (`OrderMenuItemComposer`, `OrderContainerItemComposer`, `RecurringOrderScheduleComposer`) receives them via `context.tenantId`/`context.locationId` threaded down from the just-saved parent, never re-derived from `RequestContextService`. `OrderRecurrenceService.cloneTemplateToOccurence` and `OrderService.applyOrderSnapshotV1` follow the same rule, copying from the template/reverting order since both run without (or bypassing) request context.
- **`OrderCategory` belongs to a business; the location-scoped order entities stay on tenant until stage 5.** It extends plain `ServiceBase` (constant cache scope; lists span businesses unless `?businessId=` is sent), `businessId` is required on `CreateOrderCategoryDto` and absent from the update DTO, and `OrderCategoryValidator` runs `helper.enforceBusinessScope` (a change on update → `IMMUTABLE_FIELD`). Names are unique per business (`@Unique(['businessId', 'name'])` + business-scoped `enforceUnique`). Nothing yet checks that an order's category is in its location's business. `OrderTestingUtil.seedCategories(P, businessId?)` defaults to the util's fixture business (`getDefaultBusinessId()`, also the fixture location's business).
- **`OrderService.findAll` hides cancelled orders by default.** Unless the caller passes a `status=` filter, it adds `status=ACTIVE`. Frozen orders are *not* hidden by default; they are only filtered when `isFrozen=` is passed. Code that lists orders directly through a repository (reports, `MenuItemService.syncOrderMenuItems`) must exclude `status = CANCELLED` itself, alongside `isFrozen = false`.
- **Square-linked orders lock Square-owned data.** `OrderValidator.resolveIdentity` computes `squareOwnershipViolations` (pure, `utils/square-ownership.ts`) for updates of an order with a `linked` `SquareOrderLink`, unless the context has `squareSystemWriter`. `OrderMenuItemService.remove`, `OrderContainerItemService.remove` and `OrderService.revertToRevision` call `OrderSquareStatusService.assertNotSquareOwned` first. A guard thrown inside `ServiceBase.remove`'s transaction would be wrapped as a database error, so put such checks before `super.remove`.

## Gotchas

2026-10-16 — `@IsDate()` on a DTO field without `@Type(() => Date)` rejects every JSON request (it receives a string), so order create/update never reached the validator over HTTP — every `@IsDate()` field needs `@Type(() => Date)`. The recurring-schedule `startDate`/`endDate` fields combine `@IsDate` and `@IsDateString` and are still affected.

2026-10-29 — `OrderService.updateEntity` never removed order items left out of `orderedItems` (`composeManyNestedEntity` returns every existing child, and `manager.remove` clears the removed entity's id, so the cascade re-inserted it) — work out which items are removed before calling `manager.remove`.

2026-10-29 — `OrderMenuItemComposer.updateInTransaction` never removed container items left out of `containerOrderMenuItems` (same cause as the `orderedItems` gotcha) — a nested `containerOrderMenuItems` on update is now the full contents; omitted items are deleted.

2026-10-29 — `where: { id: null }` matches any row in TypeORM 0.3, so a null `categoryId` passed the existence check and the lookup — check for null before querying.

2026-10-29 — `OrderChangeDetector` treated a field left out of an `UpdateOrderDto` (`undefined`) as a change, so every partial update (Square ingest) appended a revision and never short-circuited — `undefined` now means "not sent" (`sentAndChanged`), matching `updateEntity`; a new scalar field must use `sentAndChanged`, not `!unchanged`.
