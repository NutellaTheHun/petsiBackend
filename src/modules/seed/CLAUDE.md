---
module: src/modules/seed
last_reviewed: 2026-11-15
---

## Overview
`SeedService` populates the Postgres database with baseline reference and sample data across every domain module: inventory-areas, inventory-items, labels, menu-items, orders, recipes, templates, roles, and users. It is invoked two ways:
- `npm run seedTestDb` → `src/scripts/db/seedTestDb.ts`, which boots a full Nest application context from `AppModule` and calls `seedService.seedTestDb()` with no `ctx`, so each call creates its own internal `DatabaseTestContext`.
- Directly from `seed.service.spec.ts`, which passes in its own `DatabaseTestContext` and asserts every domain's `findAll()` returns a non-empty result afterward.

`SeedModule` imports every domain module it seeds (`InventoryAreasModule`, `InventoryItemsModule`, `LabelsModule`, `MenuItemsModule`, `OrdersModule`, `RecipesModule`, `TemplatesModule`, `RoleModule`) plus registers `User`/`Role` repositories directly via `TypeOrmModule.forFeature`, since roles/users seeding lives inline in `SeedService` rather than behind a dedicated test util.

`seedTestDb()` drives seeding in FK-dependency order — inventory areas → inventory items → labels → menu items → orders → recipes → templates → roles → users — with each domain's step delegated to that domain's own `*TestUtil`/`*TestingUtil` class (e.g. `InventoryAreaTestUtil`, `RecipeTestUtil`). Domain seeding within a module is itself layered (e.g. inventory items seeds category → package → vendor → item → size in that order) to satisfy FK constraints.

Role/user seeding (`seedRoleTestDb`, `seedUserTestDb`) is idempotent: it looks up each fixed name (`admin`/`manager`/`staff`) before inserting, so re-running the seed script against an already-seeded database is safe. `seedUserModuleTestDb` always calls `seedRoleTestDb` first since user creation assigns roles by name lookup. `seedRolesAndUsers` is a near-duplicate of this same role/user logic but is only referenced from a commented-out block in `seed.service.spec.ts` — it is not part of the `seedTestDb()` call graph.

`Role`/`User` require a `tenantId` (NOT NULL), and role assignment lives on `UserLocation` rather than a direct `User.roles` relation. `getSeedFixtureLocation()` lazily provisions (or reuses, by the fixed subdomain `seed-service-fixture-tenant`) one fixture `Tenant`, plus the owner's two businesses and one location each (`SeedService.SEED_BUSINESSES`: Petsi Pies → "Petsi Pies Downtown", Cake Shop → "Cake Shop Main"), found by fixed name so re-runs reuse them. It returns `{ tenant, location, businesses, locations }`, where `location` is the Petsi Pies one. `ensureUserLocation()` attaches the manager and staff accounts' roles via a `UserLocation` row at that location.

The owner (`admin`) is created or promoted through `bootstrapOwner` (`src/modules/users/utils/bootstrap-owner.ts`, the same function as `npm run bootstrapOwner`), so it goes through `UserService` (hashed password, validator). It has no `UserLocation` row: the owner reaches every location of both businesses. `SeedModule` imports `UserModule` and `RequestContextModule` for this.

## Enforced Patterns
- Seeding methods here call the domain test utils' legacy `init<Entity>TestDatabase(ctx)` methods (idempotent, fixed entity names, existence-checked via `findOne` before `save`) — **not** the newer prefix-based `seed<Entity>(P)` helpers that atomic test specs use for per-test isolation. Do not swap these to the `P`-prefixed variants; that would break idempotency of `npm run seedTestDb` against a database that already has seed data.
- Seed order within `seedTestDb()` follows each domain's FK dependency chain (parent entities before children, e.g. category/package/vendor before item, item before size). New seed steps must be inserted at the correct point in this chain, not appended at the end.
- Every seeding step accepts and threads through the same `DatabaseTestContext` (`ctx`) passed into `seedTestDb()`, so callers can register cleanup or share context across the whole seed run.
- `seedRoleTestDb` and the manager/staff accounts in `seedUserTestDb` write `Role`/`User` rows via their repositories directly rather than through `RoleService`/`UserService` (the owner is the exception, see Overview) — both extend `TenantScopedServiceBase`, which stamps `tenantId` from `RequestContextService`, and there's no request/CLS context to read that from outside an HTTP request. `src/modules/tenant-provisioning/tenant-provisioning.service.ts` (the `npm run provisionTenant` script) follows this same repository-bypass rationale for the identical reason.
- Most domain services seeded here are now `TenantScopedServiceBase` (or `LocationScopedServiceBase`), each behind its own module's independent default-fixture `Tenant` (keyed by that module's own subdomain, e.g. `menu-item-testing-util-fixture-tenant`, `inventory-item-testing-util-fixture-tenant` — these are **not** shared with each other or with `SeedService`'s own `seed-service-fixture-tenant`). `seed.service.spec.ts`'s `findAll()` assertions must switch `RequestContextService` to the right fixture tenant (via that domain's `*TestUtil.getDefaultTenantId()`) immediately before checking each domain's `findAll()` — get the wrong tenant in context and `findAll()` returns an empty page instead of an error, since the scoping filter just silently excludes everything. Inventory vendors, packages and categories belong to `InventoryItemTestingUtil`'s fixture business instead, and their `findAll` needs no request context.

## Gotchas
