---
module: src/modules/seed
last_reviewed: 2026-12-15
---

## Overview
`SeedService` populates the Postgres database with baseline reference and sample data across every domain module: inventory-areas, inventory-items, labels, menu-items, orders, recipes, templates, roles, and users. It is invoked two ways:
- `npm run seedTestDb` → `src/scripts/db/seedTestDb.ts`, which boots a full Nest application context from `AppModule` and calls `seedService.seedTestDb()` with no `ctx`, so each call creates its own internal `DatabaseTestContext`.
- Directly from `seed.service.spec.ts`, which passes in its own `DatabaseTestContext` and asserts every domain's `findAll()` returns a non-empty result afterward. It then runs `seedTestDb` a second time and asserts the row count of every mapped table (entity and join tables) is unchanged, so a non-idempotent seed step fails the suite.

`SeedModule` imports every domain module it seeds (`InventoryAreasModule`, `InventoryItemsModule`, `LabelsModule`, `MenuItemsModule`, `OrdersModule`, `RecipesModule`, `TemplatesModule`, `RoleModule`) plus registers `User`/`Role` repositories directly via `TypeOrmModule.forFeature`, since roles/users seeding lives inline in `SeedService` rather than behind a dedicated test util.

`seedTestDb()` drives seeding in FK-dependency order — inventory areas → inventory items → labels → menu items → orders → recipes → templates → roles → users — with each domain's step delegated to that domain's own `*TestUtil`/`*TestingUtil` class (e.g. `InventoryAreaTestUtil`, `RecipeTestUtil`). Domain seeding within a module is itself layered (e.g. inventory items seeds category → package → vendor → item → size in that order) to satisfy FK constraints.

Role/user seeding (`seedRoleTestDb`, `seedUserTestDb`) is idempotent: it looks up each fixed name (`admin`/`manager`/`staff`) before inserting, so re-running the seed script against an already-seeded database is safe. `seedUserModuleTestDb` always calls `seedRoleTestDb` first since user creation assigns roles by name lookup. `seedRolesAndUsers` is a near-duplicate of this same role/user logic but is only referenced from a commented-out block in `seed.service.spec.ts` — it is not part of the `seedTestDb()` call graph.

`Role`/`User` are global (no business column, names unique app-wide), and role assignment lives on `UserLocation` rather than a direct `User.roles` relation. `getSeedFixtureLocation()` lazily provisions (or reuses) the owner's two businesses and one location each (`SeedService.SEED_BUSINESSES`: Petsi Pies → "Petsi Pies Downtown", Cake Shop → "Cake Shop Main"), found by fixed name so re-runs reuse them. It returns `{ location, businesses, locations }`, where `location` is the Petsi Pies one. `ensureUserLocation()` attaches the manager and staff accounts' roles via a `UserLocation` row at that location.

The owner (`admin`) is created or promoted through `bootstrapOwner` (`src/modules/users/utils/bootstrap-owner.ts`, the same function as `npm run bootstrapOwner`), so it goes through `UserService` (hashed password, validator). It has no `UserLocation` row: the owner reaches every location of both businesses. `SeedModule` imports `UserModule` and `RequestContextModule` for this.

## Enforced Patterns
- Seeding methods here call the domain test utils' legacy `init<Entity>TestDatabase(ctx)` methods (idempotent, fixed entity names, existence-checked via `findOne` before `save`) — **not** the newer prefix-based `seed<Entity>(P)` helpers that atomic test specs use for per-test isolation. Do not swap these to the `P`-prefixed variants; that would break idempotency of `npm run seedTestDb` against a database that already has seed data.
- Seed order within `seedTestDb()` follows each domain's FK dependency chain (parent entities before children, e.g. category/package/vendor before item, item before size). New seed steps must be inserted at the correct point in this chain, not appended at the end.
- Every seeding step accepts and threads through the same `DatabaseTestContext` (`ctx`) passed into `seedTestDb()`, so callers can register cleanup or share context across the whole seed run.
- `seedRoleTestDb` and the manager/staff accounts in `seedUserTestDb` write `Role`/`User` rows via their repositories directly (find by name, then create), rather than through `RoleService`/`UserService` (the owner is the exception, see Overview).
- Manager and staff go through `ensureSeedUser(userRepo, name, password)` (`utils/seed-user.util.ts`), which stores the password bcrypt-hashed (`hashPassword`) so `AuthService` can log them in. A row whose stored password isn't a bcrypt hash (seeded before hashing) is re-hashed and saved; a hashed one is left alone, so re-runs write nothing. Never `save` a `User` with a raw password.
- Location-scoped services (orders, inventory areas and counts; `LocationScopedServiceBase`): `seed.service.spec.ts` reads them with `{ isOwner: true, locations: [] }` in the request context. Users, roles and locations are global and read with no request context. Every catalog entity belongs to a fixture business (inventory items, sizes, vendors, packages and categories to `InventoryItemTestingUtil`'s; menu item sizes and categories, label types and labels to `MenuItemTestingUtil`'s), and their `findAll` needs no request context either.

## Gotchas
