---
module: src/modules/reports
last_reviewed: 2026-12-22
---

## Overview

The reports module lets managers define, store, and execute data reports against order/order-item data. It has three main services:

- **`ReportDefinitionService`** — CRUD for `ReportDefinition` entities. `findAll` is role-aware: it lists `visibility: 'management'` definitions only to managers and admins; everyone else sees `staff` definitions only (`canSeeManagementReports`, see below).
- **`ReportExecutionService`** — executes a saved definition against all of the store's data. Enforces the definition's visibility, resolves each section's entity key through `ENTITY_QUERY_CONFIG`, builds a TypeORM `QueryBuilder` dynamically from the `FIELD_REGISTRY`, applies the shared row scope, filters (fixed or runtime-param), optional `groupBy`, and optional aggregates, then returns typed `ReportResultDto` data.
- **`ReportSchemaService`** — exposes the `FIELD_REGISTRY` as a frontend-safe DTO, stripping internal fields (`select`, `alias`, `joins`).

`ReportDefinition` stores its configuration entirely in two JSONB columns (`params: JsonReportParam[]`, `sections: JsonReportSection[]`). Sections are typed discriminated unions: `'text'`, `'table'`, and `'metric'`.

The `FIELD_REGISTRY` (`registries/index.ts`) is the single source of truth mapping entity keys (`orders`, `orderMenuItems`) to their queryable fields. It is shared by execution (query building) and schema (UI discovery).

## Enforced Patterns

**Field registry is the gatekeeper for all query construction.** `ReportExecutionService` resolves every column, filter field, groupBy field, and aggregate field through `FIELD_REGISTRY[section.entity].fields[fieldKey]`. An unknown key throws `AppHttpException(400)` immediately. Never bypass the registry to build raw SQL or add hard-coded selects — all join logic and column aliasing must flow through `FieldRegistryEntry.select`, `FieldRegistryEntry.alias`, and `FieldRegistryEntry.joins`.

**Join deduplication via `addedJoinAliases` set.** Both `processTableSection` and `processMetricSection` track which join aliases have already been added and skip re-adding them. When adding a new field to a registry entry, always declare all required joins in `FieldRegistryEntry.joins`; the execution service will merge them automatically.

**Every run reads all data.** `POST /reports/definitions/:id/execute` has no run scope: no location or business filter, and no reserved runtime params. `locationId` and `businessId` are ordinary param names that only matter if a definition's param filter references them. The route is `@Roles(ROLE_STAFF, ROLE_MANAGER, ROLE_ADMIN)` with no `@LocationScope`; the service enforces visibility.

**One row-scoping step for every query section.** `applyRowScope(qb, entity, alias)` is the only place rows are scoped, called by both `processTableSection` and `processMetricSection`. It adds `isFrozen = false` and `status = 'ACTIVE'` for `'orders'` sections (the caller can't turn this off; `orderMenuItems` sections don't filter on the parent order's frozen or cancelled state). Nothing else. `Order` and `OrderMenuItem` still carry a scalar `locationId` until the orders refactor, but reports ignore it, and a new entity key in `ENTITY_QUERY_CONFIG` doesn't need one.

**Visibility is flat, one helper.** `canSeeManagementReports` (`utils/report-visibility.ts`) is the single rule, used by both `ReportDefinitionService.findAll` and `ReportExecutionService.execute`: managers and admins (today a manager/admin role held at *any* location in the `locations` claim, or the owner — both go away with flat user roles) get `management` definitions; every role gets `staff` ones. Change visibility there, not in either service.

**Visibility is enforced at execution, not just at list time.** `execute` on a `management` definition throws `ForbiddenException` unless `canSeeManagementReports` passes, so a staff caller who knows a definition id still gets a 403. There is no `roles` request-context key yet; don't read one.

**`isChildrenExpansion` fields have no `select` value and trigger a separate query.** The `children` field in `orderMenuItemsRegistry` sets `isChildrenExpansion: true` and `select: ''`. The execution service detects this flag, adds `__parentId` to the raw query, then performs a second `orderMenuItemRepo.find` with `In(parentIds)` to hydrate `containerOrderMenuItems`. Do not give expansion fields a real `select` value — it breaks the detection logic.

**Two separate testing modules for different test scopes.** `getReportsTestingModule()` covers definition CRUD (includes only `ReportDefinition`, mocks `ReportExecutionService`). `getReportsExecutionTestingModule()` covers execution (registers all order and menu-item entities (plus `Business`, which the catalog entities still reference), so the query builder can join across them, and mounts `ReportDefinitionController` with the real execution service for HTTP specs via `createHttpTestApp`). Tests that assert execution behavior must use the execution testing module. Fixtures use fake `locationId` values (no FK); reports ignore the column.

**Aggregate column labels become raw row keys.** Aggregate results are mapped from `__agg_N` keys to the `agg.label` string. If two aggregates share the same label, the second overwrites the first. Ensure labels are unique within a section's `aggregates` array.

**Report definitions are global.** `ReportDefinition` has no business column: every definition is visible app-wide (subject only to `visibility`), and every run reads all rows. `ReportDefinitionService` predates the `ServiceBase` hierarchy (bespoke CRUD, no validator/cache) and isn't on it; `findOne` and `ReportExecutionService.execute` 404 only on a missing id.

**PUT is a full replace with an optimistic version.** One `ReportDefinitionDto` serves `POST` and `PUT /reports/definitions/:id`. Every field (`name`, `visibility`, `showHeader`, `params`, `sections`) is required, and a missing one is a 400 `INVALID_REQUEST` from the DTO layer. `ReportDefinition.version` (`@EntityVersionColumn()`) starts at 1 and is returned in responses; create ignores a sent `version`. On update, `version` is required (`requireVersion` from `service.base.ts`, 400 `INVALID_REQUEST` on `version`), and the first statement of `ReportDefinitionService.update`'s transaction is its own compare-and-set (increment where id and version match). No row matched is a 409 `VERSION_CONFLICT` with the row untouched. An echo PUT still bumps. Since the service isn't on `ServiceBase`, it carries this check itself — keep it in sync with `ServiceBase.update`. Build full bodies in specs with `reportDefinitionToDto` (`utils/entity-transformers/`).

## Gotchas
