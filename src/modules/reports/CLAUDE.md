---
module: src/modules/reports
last_reviewed: 2026-11-30
---

## Overview

The reports module lets managers define, store, and execute data reports against order/order-item data. It has three main services:

- **`ReportDefinitionService`** — CRUD for `ReportDefinition` entities. `findAll` is role-aware: it lists `visibility: 'management'` definitions only for the owner or a caller with manager/admin at *any* location (from the `locations` claim); everyone else sees `staff` definitions only.
- **`ReportExecutionService`** — executes a saved definition against live data. Resolves the run's scope (location, business or everything) from the runtime params, authorizes it, resolves each section's entity key through `ENTITY_QUERY_CONFIG`, builds a TypeORM `QueryBuilder` dynamically from the `FIELD_REGISTRY`, applies the shared row scope, filters (fixed or runtime-param), optional `groupBy`, and optional aggregates, then returns typed `ReportResultDto` data.
- **`ReportSchemaService`** — exposes the `FIELD_REGISTRY` as a frontend-safe DTO, stripping internal fields (`select`, `alias`, `joins`).

`ReportDefinition` stores its configuration entirely in two JSONB columns (`params: JsonReportParam[]`, `sections: JsonReportSection[]`). Sections are typed discriminated unions: `'text'`, `'table'`, and `'metric'`.

The `FIELD_REGISTRY` (`registries/index.ts`) is the single source of truth mapping entity keys (`orders`, `orderMenuItems`) to their queryable fields. It is shared by execution (query building) and schema (UI discovery).

## Enforced Patterns

**Field registry is the gatekeeper for all query construction.** `ReportExecutionService` resolves every column, filter field, groupBy field, and aggregate field through `FIELD_REGISTRY[section.entity].fields[fieldKey]`. An unknown key throws `AppHttpException(400)` immediately. Never bypass the registry to build raw SQL or add hard-coded selects — all join logic and column aliasing must flow through `FieldRegistryEntry.select`, `FieldRegistryEntry.alias`, and `FieldRegistryEntry.joins`.

**Join deduplication via `addedJoinAliases` set.** Both `processTableSection` and `processMetricSection` track which join aliases have already been added and skip re-adding them. When adding a new field to a registry entry, always declare all required joins in `FieldRegistryEntry.joins`; the execution service will merge them automatically.

**A report run is scoped by two reserved runtime params.** `POST /reports/definitions/:id/execute` reads `params.locationId` or `params.businessId` (`resolveScope`; both at once, or a non-positive-integer id, is a 400):
- **Location scope** — authorized by `RoleGuard` through `@LocationScope('body', 'params.locationId', { optional: true })` on the route (an assignment at that location, holding one of the route's roles). `authorizeScope` repeats the check so the service is safe on its own. Rows: `<alias>.locationId = :locationId`.
- **Business scope** — authorized in `authorizeScope`: the owner, or a caller with an assignment at some location of that business (loaded from the `Location` repo). Rows: inner join to `Location` on `<alias>.locationId`, matching its `businessId`.
- **No scope** — owner only (403 otherwise). Rows: everything.

Both keys stay in `runtimeParams`, so a definition's param filter can also reference them. Because `@LocationScope` is `optional` here, a run without `params.locationId` falls back to the plain `@Roles` check in the guard and relies on the service for the rest — don't drop the service check.

**One row-scoping step for every query section.** `applyRowScope(qb, entity, alias, scope)` is the only place rows are scoped, called by both `processTableSection` and `processMetricSection`. It always adds `isFrozen = false` and `status = 'ACTIVE'` for `'orders'` sections (the caller can't turn this off; `orderMenuItems` sections don't filter on the parent order's frozen or cancelled state), then applies the location or business filter above. Both `Order` and `OrderMenuItem` carry a scalar `locationId`; a new entity key in `ENTITY_QUERY_CONFIG` must too, or business/location scoping breaks.

**Visibility is enforced at execution, not just at list time.** For a `management` definition, `execute` requires the owner, or a manager/admin role at the scoped location (location scope) or at any location of the scoped business (business scope) — computed from the `locations` claim, filtered to the scope by `authorizeScope`. A manager role elsewhere doesn't count. Otherwise `ForbiddenException`. There is no `roles` request-context key; don't read one.

**`isChildrenExpansion` fields have no `select` value and trigger a separate query.** The `children` field in `orderMenuItemsRegistry` sets `isChildrenExpansion: true` and `select: ''`. The execution service detects this flag, adds `__parentId` to the raw query, then performs a second `orderMenuItemRepo.find` with `In(parentIds)` to hydrate `containerOrderMenuItems`. Do not give expansion fields a real `select` value — it breaks the detection logic.

**Two separate testing modules for different test scopes.** `getReportsTestingModule()` covers definition CRUD (includes only `ReportDefinition`, mocks `ReportExecutionService`). `getReportsExecutionTestingModule()` covers execution (registers all order and menu-item entities plus `Location`, so the query builder can join across them, and mounts `ReportDefinitionController` with the real execution service for HTTP specs via `createHttpTestApp`). Tests that assert execution behavior must use the execution testing module. Scoping specs need real `Location` rows (`seedLocation`) in two businesses (`seedBusiness`); the older fixtures use a fake `locationId` (no FK) and only work for unscoped owner runs.

**Aggregate column labels become raw row keys.** Aggregate results are mapped from `__agg_N` keys to the `agg.label` string. If two aggregates share the same label, the second overwrites the first. Ensure labels are unique within a section's `aggregates` array.

**Report definitions are global.** `ReportDefinition` has no business column: every definition is visible app-wide (subject only to `visibility`), and which rows a run reads is decided by the run's scope, not the definition. `ReportDefinitionService` predates the `ServiceBase` hierarchy (bespoke CRUD, no validator/cache) and isn't on it; `findOne` and `ReportExecutionService.execute` 404 only on a missing id.

**PUT is a full replace with an optimistic version.** One `ReportDefinitionDto` serves `POST` and `PUT /reports/definitions/:id`. Every field (`name`, `visibility`, `showHeader`, `params`, `sections`) is required, and a missing one is a 400 `INVALID_REQUEST` from the DTO layer. `ReportDefinition.version` (`@EntityVersionColumn()`) starts at 1 and is returned in responses; create ignores a sent `version`. On update, `version` is required (`requireVersion` from `service.base.ts`, 400 `INVALID_REQUEST` on `version`), and the first statement of `ReportDefinitionService.update`'s transaction is its own compare-and-set (increment where id and version match). No row matched is a 409 `VERSION_CONFLICT` with the row untouched. An echo PUT still bumps. Since the service isn't on `ServiceBase`, it carries this check itself — keep it in sync with `ServiceBase.update`. Build full bodies in specs with `reportDefinitionToDto` (`utils/entity-transformers/`).

## Gotchas
