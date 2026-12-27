# Refactor brief 1: Remove multi-tenancy, introduce `Business`

> **Superseded by the single-business refactor** (`prd/single-business-single-site/prd.md`). The app now runs one business at one store, with no `Business` or `Location` entity, no owner and a single Square connection. Kept as history only.


Grill me on this plan. Stress-test the model, the visibility rules and the migration order before I build it.

## Background

- NestJS + TypeORM + PostgreSQL backend for a bakery ordering/inventory app (Petsi Pies).
- I built multi-tenancy (aimed at selling this as a product to other businesses). I now regret it: it adds complexity that doesn't pay for itself. The real goal is getting this into production for one owner.
- The owner runs **two businesses**: Petsi Pies (one or more locations) and a **Cake Shop** opening soon. Each has its **own Square account**.
- Not in production yet. **No migrations exist.** Prod config has `synchronize: false`, testing uses `synchronize: true`, so schema changes are just entity edits for now.

## Current state (tenancy footprint)

- About 6,400 mentions of `tenant` across 360 files. Every module except `revision-history` touches it. The Square module is the largest (about 1,700 refs, covered in brief 2).
- `src/common/base/tenant-scoped-service.base.ts`: `TenantScopedServiceBase` overrides `findOne`/`remove`/`applyScope`/`getCacheScope` to filter on `entity.tenantId`, reading `tenantId` from `RequestContextService` (CLS).
- `src/common/base/location-scoped-service.base.ts`: `LocationScopedServiceBase` **extends** the tenant base and adds location filtering, `assertLocationAuthorized` and location-aware cache keys. `isTenantAdmin` bypasses location checks.
- `src/common/middleware/TenantResolutionMiddleware.ts`: looks up the tenant from the request's subdomain. `AppModule` has to exclude app-level Square routes (webhook, OAuth callback) from it, and `createHttpTestApp` doesn't apply it, so HTTP tests can't catch problems with it.
- JWT (`src/modules/auth/utils/jwt-payload.ts`): claims `tenantId`, `isTenantAdmin`, `locations[]`, `features[]`. `AuthGuard` copies them into the CLS namespace.
- Modules to delete: `src/modules/tenants`, `src/modules/tenant-provisioning`, the `provisionTenant` script, and the tenant parts of `seed`.
- Feature flags: `TenantFeature` (tenant-enabled features) ∩ `RoleFeature` (role grants), resolved in `effective-features.resolver.ts`. `isTenantAdmin` bypasses the role half.
- `TenantAdminGuard` (`src/modules/square/guards/tenant-admin.guard.ts`) checks `isTenantAdmin === true`.
- Composite uniques that include `tenantId`: `MenuItem`, `Template`, `LabelType`, `User`, `Role`, `DynamicPropertyConfig` (`tenantId, holderEntityType, propertyName`), Settings (partial unique indexes), and more.
- Services on `TenantScopedServiceBase` (the catalog/definition side): menu-item, menu-item-category, menu-item-size, menu-item-container-item, order-category, recipe, recipe-category, recipe-sub-category, recipe-ingredient, inventory-item, inventory-item-category/vendor/package/size, label, label-type, template, template-menu-item, role, role-feature, user, location, dynamic-property-config.
- Services on `LocationScopedServiceBase` (operational side): order, order-menu-item, order-container-item, recurring-order-schedule, inventory-area, inventory-area-item, inventory-area-count, settings, user-location.
- `tenantId` is passed through nested composers via `ResolverContext`, through child create DTOs ("populated internally, not client-supplied"), and through `ValidatorHelper.enforceNestedOwnership(..., tenantId, ...)`.

## Decisions made so far

1. **Remove tenancy entirely.** No request-level tenant, no subdomain resolution, no `tenantId` in the JWT or CLS.
2. **Keep multi-location** as it is: `Location`, `UserLocation`, `LocationScopedServiceBase` (now extending `ServiceBase` directly), `RoleGuard` + `@LocationScope`, and `assertLocationAuthorized` for locations the guard can't see.
3. **Catalog visibility is location-based**, which requires a grouping, so introduce a small **`Business`** entity:
   - `Business` 1—* `Location` (each location belongs to exactly one business).
   - `Business` 0..1 `SquareConnection` (brief 2).
   - Catalog rows (menu items, menu categories, recipes, recipe categories, inventory items and their lookups, templates, possibly labels, order categories) get a **nullable `businessId`**: `null` = shared by all businesses, otherwise owned by that business.
   - A user sees catalog rows where `businessId IS NULL OR businessId IN (businesses of the user's locations)`. The owner sees everything.
4. **The same name may exist in both shops.** Both can have a "Chocolate Cake". Uniqueness becomes per business (partial unique indexes, like `Setting` already uses for its null-location default).
5. **Rename, don't delete, `isTenantAdmin`.** It really means "owner / admin over all locations" (e.g. `isOwner`). `TenantAdminGuard` becomes `OwnerGuard`; move it to `src/common/` if more than Square uses it.
6. **Operational data gets no `businessId`.** Orders, inventory counts, settings and user-location rows stay location-scoped; their business is derived through the location.

### How this must differ from the tenancy being removed
- No request-level tenant resolution; the filter lives in one place.
- One login across both shops. Users reach a business through `UserLocation`.
- Visibility is a **filter, not isolation**: shared rows are allowed (flour, sub-recipes reused by the cake shop).

## Proposed rules to enforce

- Anything a parent references must be **shared or in the same business** as the parent: order items vs. the order's location's business, recipe ingredients vs. the recipe, menu container contents, template items.
- A `Location` can't change business after create (same `IMMUTABLE_FIELD` pattern as `locationId`).
- Cache keys for catalog services fold in the set of businesses the caller can see, as `LocationScopedServiceBase.getCacheScope` does today for locations. Invalidation can stay global.

## Open questions to grill on

- **Name collisions between shared and business rows:** can a shared "Chocolate Cake" coexist with a Cake Shop "Chocolate Cake"? (A Cake Shop user would see both.) Proposed rule: unique among the rows that are ever visible together. That means a business row collides with a shared row of the same name, but not with another business's row. How do you enforce that? Partial indexes can't express it, so it has to go in the validator.
- **Which entities get `businessId`?** For each one: menu items/categories, recipes/categories/sub-categories, inventory items + category/vendor/package, templates, labels/label types, order categories, report definitions, dynamic property configs, roles. Which stay global?
- **Users and roles:** usernames become globally unique; roles become global (unique on name). Is that right, or are roles per business?
- **Settings:** today it's a tenant default plus a location override. Is a global default plus a location override enough, or do you want a business-level layer in between?
- **Feature flags:** `TenantFeature` goes away. Keep `RoleFeature`, or drop feature flags entirely, since roles already gate routes? (`SQUARE_INTEGRATION` is replaced by "a connection exists"; see brief 2.)
- **Changing a row's business** (e.g. sharing a previously cake-only item): allowed? What happens to references that would then break the "shared or same business" rule?
- **Where the visibility filter lives:** a `BusinessScopedServiceBase` (risk: rebuilding the tenant base under another name) or a smaller `applyScope` mixin or helper?
- **What the owner sees:** everything, or a business switcher in the UI (a frontend concern, but it affects whether `findAll` takes a `businessId` filter)?
- **Migration order:** do this in one pass so tenancy never half-exists? How do the test patterns (`P` prefix, `DatabaseTestContext`, `*-testing.module.ts`, `TestRequestContextService`) change? Today many specs seed a tenant first.
- **Docs:** `CLAUDE.md` files across `src/common/base`, modules and the root mention tenants and need rewriting.

## Related briefs

- Brief 2 (Square) depends on `Business`.
- Brief 3 (nested DTOs) gets simpler once `tenantId` no longer flows through child DTOs and composers.
- Brief 4 (other findings): independent cleanups.

## Resolved decisions (grill session 2026-11-15)

These supersede "Decisions made so far" #3–4 and "Proposed rules" where they conflict.

1. **Visibility is a clutter filter, not a security boundary.** Catalog reads aren't scoped per caller. `findAll` takes an optional `?businessId=`. The only enforced rule is integrity: references must be same-business.
2. **No shared rows.** `businessId` is `NOT NULL` on every partitioned entity. Uniqueness is a plain `@Unique(['businessId', 'name'])`. No partial indexes, no shared-vs-business collision check.
3. **Partitioned (`businessId NOT NULL`):** MenuItem, MenuItemCategory, MenuItemSize, Recipe, RecipeCategory, RecipeSubCategory, InventoryItem, InventoryItemCategory, InventoryItemVendor, InventoryItemPackage, InventoryItemSize, Template, LabelType, OrderCategory.
   **Derived from parent (no column):** MenuItemContainerItem, Label, RecipeIngredient, TemplateMenuItem.
   **Global:** User, Role, DynamicPropertyConfig, ReportDefinition.
4. **Same-business edges** are enforced in validators by one new `ValidatorHelper.enforceSameBusiness(refs, businessId, errMap)` → `REFERENCE_NOT_FOUND`. No composite FKs, because TypeORM nulls shared join columns. Operational edges (order item → menu item, template → location, inventory-area item → inventory item) compare against the location's business. `enforceNestedOwnership` loses its `tenantId` parameter.
5. **Users and roles are global.** Username unique, role name unique. Roles are still assigned per location through `UserLocation`.
6. **Settings:** global default (`businessId IS NULL`) plus a business override. The location layer is dropped. `GET /settings/effective?locationId=` keeps its shape (location → business → override ?? default). Writes are `OwnerGuard`. `SettingsService` moves to plain `ServiceBase`.
7. **Feature flags are deleted entirely:** TenantFeature, RoleFeature, FeatureGuard, resolver, `@RequiresFeature`, `features[]` in the JWT, and the `GLOBAL_GUARDS` entry and harness option. `SQUARE_INTEGRATION` becomes "a SquareConnection exists" (brief 2).
8. **`businessId` is immutable everywhere**, including `Location`. It's not in update DTOs. Rows never move between businesses. "Copy to other business" may come later.
9. **Catalog writes:** `@Roles` alone (role at any location). Managers can edit either business's catalog. Root create DTOs require `businessId`, and children inherit it in composers.
10. **Owner:** `isTenantAdmin` → `isOwner` (column, DTO, CLS, JWT). Only an owner can grant or revoke it, and the last owner can't be removed. `npm run createOwner -- <username>` (idempotent) replaces `provisionTenant`, and the seed reuses it. The owner needs no UserLocation rows. `ROLE_ADMIN` stays as the top per-location role. `TenantAdminGuard` → `src/common/` `OwnerGuard`.
11. **`Business`:** `{ id, name unique, timestamps }`. `GET` for any authenticated user. Create and update are `OwnerGuard`. No delete; FKs are `RESTRICT`. `Location.businessId` is `NOT NULL`, required, immutable. Location create is owner-only.
12. **Filter location:** no new base class. `TenantScopedServiceBase` is deleted. `ServiceBase.findAll` gets a `businessId` option, applied in `applyScope`, and returns 400 if the entity has no `businessId` column. It's already part of the `ControllerBase` cache key through the options JSON, and catalog `getCacheScope` becomes a constant. `LocationScopedServiceBase` extends `ServiceBase` and uses `isOwner()`.
13. **Reports** (fixed in stage 5): `execute` takes a `locationId` or `businessId` scope. A business scope requires the owner or a role at a location in that business; no scope is owner-only. One `applyReportScope` covers both table and metric sections. Two existing bugs get fixed: order queries have no tenant/location predicate today, and the `roles` CLS key is never set, so management reports always return 403.
14. **Tests:** `seedBusiness(repo, P)` and `seedLocation(repo, P, businessId)` go in `src/test/seed/`, and each spec owns its business. Catalog specs need no request context. `RequestContextValues` loses `tenantId` and `roles`. New required tests: foreign-business rejection per edge (validator spec, using a second business), `businessId` immutability, one generic `ServiceBase` `businessId` filter test, and `OwnerGuard` HTTP tests (settings writes, business and location create, `isOwner` granting).

### Stages (each stage passes build + lint + test on `refactorA`)

1. Delete feature flags.
2. `isTenantAdmin` → `isOwner`, `OwnerGuard` in common, owner-only granting, `createOwner` script.
3. Add `Business` and `Location.businessId` (alongside tenant) and update the seed.
4. Catalog modules, one commit each, lookups first: `tenantId` → `businessId`, `ServiceBase`, uniques, `enforceSameBusiness`, immutability.
5. Operational: drop `tenantId`, rebase `LocationScopedServiceBase`, Settings rework, operational same-business edges, report scoping and bug fixes.
6. Brief 2 (Square on `Business`).
7. Remove tenancy: base class, middleware and `AppModule` excludes, JWT/CLS `tenantId`, `tenants` and `tenant-provisioning` modules, `provisionTenant`, global user/role uniques. Afterwards `grep -ri tenant src` comes back empty.
8. Docs: rewrite the `CLAUDE.md` files, regenerate swagger and frontend types.
