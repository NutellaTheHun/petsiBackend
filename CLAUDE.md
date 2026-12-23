# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev           # dev server with watch
npm run build         # production build (nest build)
npm run lint          # eslint --fix across src/ and test/
npm run test          # all unit tests (serial --runInBand)
npm run test:watch    # unit tests in watch mode
npm run test:e2e      # e2e tests (test/jest-e2e.json)
npm run seedTestDb    # seed the test PostgreSQL database
npm run clearTestDb   # wipe the test PostgreSQL database
npm run bootstrapAdmin -- --username <u> [--password <p>]  # create a user with admin, or add admin to one (idempotent)
```

Outside `NODE_ENV=production`, booting the app rewrites `swagger.json` from the live document.

`npm run lint` rewrites files repo-wide. The repo is lint-clean (0 errors), so keep it that way: fix new errors with real types rather than `eslint-disable` or `as any`.

To run a single test file:

```bash
npx jest --runInBand src/modules/orders/services/order.service.spec.ts
```

## Architecture

NestJS + TypeORM + PostgreSQL backend for a restaurant/food-ordering app.

### Directory layout

- `src/common/base/` — abstract base classes shared by all modules
- `src/common/exceptions/` — global exception filter, typed HTTP exceptions, DB error handler
- `src/common/validation/` — business-rule validation helpers (separate from class-validator)
- `src/infrastructure/database/typeorm/` — two TypeORM configs: prod and testing
- `src/modules/<domain>/` — one NestJS module per domain (orders, menu-items, recipes, etc.)
- `src/modules/revision-history/` — generic change-history table used across domains

### Business model

There is no tenancy. One business owner runs several **businesses** (`src/modules/businesses/`), each with one or more **locations**. A location's `businessId` is set on create and never changes.

- **Catalog data is partitioned by business.** Menu items and their categories and sizes, recipes and their categories and sub-categories, inventory items and their categories, vendors, packages and sizes, templates, label types and order categories each carry a non-null `businessId` (FK `RESTRICT`), unique on `(businessId, name)`. Nothing is shared. `businessId` is required on create and immutable (absent from update DTOs, `IMMUTABLE_FIELD` from the validator). Child rows (container items, labels, recipe ingredients, template items) have no business column and take their parent's business.
- **Operational data is location-scoped** (orders, recurring schedules, inventory areas and counts) through `LocationScopedServiceBase`. Its business is its location's business.
- **Visibility is a filter, integrity is enforced.** `findAll` takes an optional `businessId` query param, and omitting it means every business. A row may only reference rows of the same business, checked by `ValidatorHelper.enforceSameBusiness` (`REFERENCE_NOT_FOUND`).
- **Global:** users, roles, dynamic-property configs and report definitions. Settings are one fixed row per registered key, created at boot. Every role reads them and admins edit values (`src/modules/settings/CLAUDE.md`). Every report run reads all data. Management reports are for managers and admins, staff reports for every role (`src/modules/reports/CLAUDE.md`).
- There are no feature flags. Roles alone gate routes, and `admin` is the top role.

Patterns for partitioned and location-scoped services: `src/common/base/CLAUDE.md`. Same-business and immutability helpers: `src/common/validation/CLAUDE.md`.

### Base class hierarchy and lifecycle hooks

See `src/common/base/CLAUDE.md`.

### Parent → child writes

Every `POST` and `PUT` takes the full editable entity: one DTO per entity serves both, every field is required (a missing one is a 400 `INVALID_REQUEST`), and a nullable field takes `null` to clear (`@RequiredNullable()`). The one exception is the user password, write-only on update. A parent writes its children through its own request. Every child array is required and is the full set: rows without `id` are created, rows with `id` are updated, and missing children are deleted (`[]` deletes all). A single nullable child (an order's `recurrenceSchedule`) is required too, and `null` removes it. Each child has one full row DTO, and child endpoints are read-only. Every root entity with a `PUT` carries a `version`: the `PUT` sends the one last read, and a stale one is a 409 `VERSION_CONFLICT`. Build requests (in internal writers and specs) through the entity's `<entity>ToDto` function. See `src/common/base/CLAUDE.md` → "Parent → child write contract" and "Optimistic versioning".

### Revision history

`ServiceBase.update` always loads, applies and saves, and every update bumps `version`. There is no change detection and no "nothing changed" short-circuit. Revision-tracked domains (orders, menu items) diff a before-snapshot against an in-transaction reload (`diffSnapshots`) and write a revision only when the diff isn't empty. `version` is never part of a snapshot, so **an echoed PUT bumps the version but writes no revision**. Revision-history internals and pruning-cron details: see `src/modules/revision-history/CLAUDE.md`.

### Validation layers

DTO decorators check only presence, type, dropdown membership and id format, and a failure there is a 400 `INVALID_REQUEST` (a frontend bug, logged). Since every field is required, a missing field or child array is one of these. Rules about user-entered values belong in the domain validator and come back as a 400 `VALIDATION_ERROR` tree. A validator gets the full request plus the stored entity (`ctx.stored`, none on create), so cross-field rules see the whole entity and an immutable field (`businessId`, `locationId`) passes when echoed and is `IMMUTABLE_FIELD` when changed. See `src/common/validation/CLAUDE.md` → "Division between DTO and business validator" before adding a check.

### Database configuration

`selectTypeOrmModule()` picks the config by `NODE_ENV`: non-`production` uses `TypeORMPostgresTesting`, which reads `DB_TEST_DATABASE` and sets `synchronize: true`. Production uses `TypeORMPostgresProd` (no synchronize).

### Logging

There is no application logger wrapper. Logs come from exactly three places: the pino-http access line (`LoggerModule.forRoot` in `AppModule`), `GlobalHttpExceptionFilter` (the only component that logs errors — see `src/common/exceptions/CLAUDE.md`), and `ControllerBase`'s debug-level cache events. `setupApp` installs nestjs-pino as Nest's app logger. Outside `NODE_ENV=production` output goes through `pino-pretty`; production writes plain JSON lines. Inject nestjs-pino's `PinoLogger` if a component genuinely needs to log.

### Testing

Tests are always run sequentially with the --runInBand flag.

Tests hit a **real PostgreSQL database** (`DB_TEST_DATABASE`) — no mock repositories.

Each module ships a `*-testing.module.ts` with a factory function (e.g., `getOrdersTestingModule()`). Pass service class overrides via the options object to inject testable subclasses. `RevisionHistoryService` is mocked by default in all testing modules; pass `mockRevisionHistory: false` to test against the real table.

`DatabaseTestContext` registers cleanup callbacks and executes them LIFO to respect FK constraints. Use it as a safety net for entities that don't have an explicit delete test.

`TestRequestContextService` is the mock for `RequestContextService` injected in all testing modules.

#### Test pattern — atomic tests with unique prefix

Every spec file that touches the database must follow this pattern:

**1. Unique prefix per file**
```typescript
const P = `t${Date.now()}`;
```
All entity names created in the file use this prefix (e.g., `${P}-food-cat`). This prevents cross-run conflicts when a previous test run left entities behind.

**2. Two-tier setup**
- `beforeAll` — bootstrap the NestJS testing module + create reference data (categories, vendors, packages — entities that tests read but never mutate) using the unique prefix. `afterAll` deletes them in FK-safe order.
- `beforeEach` / `afterEach` — for entities created by individual tests. Each test registers its created entities on a per-test `DatabaseTestContext` that is flushed in `afterEach`.

```typescript
let testCtx: DatabaseTestContext;
beforeEach(() => { testCtx = new DatabaseTestContext(); });
afterEach(async () => { await testCtx.executeCleanupFunctions(); });
```

**3. Entity lifecycle as explicit describe chains**
When testing create → update → delete on the same entity, use a shared variable within a `describe` block and reference entities by ID — never by querying `{ where: {} }` or `{ take: 1 }`.

```typescript
describe('item lifecycle', () => {
    let item: InventoryItem;

    it('should create', async () => {
        item = await service.create({ name: `${P}-item`, categoryId: category.id, ... });
        expect(item.id).toBeDefined();
    });

    it('should update', async () => {
        await service.update(item.id, { name: `${P}-item-updated` });
        const reloaded = await repo.findOneOrFail({ where: { id: item.id } });
        expect(reloaded.name).toBe(`${P}-item-updated`);
    });

    it('should delete', async () => {
        await service.remove(item.id); // self-cleaning — no cleanup registration needed
        await expect(service.findOne(item.id)).rejects.toThrow(NotFoundException);
    });
});
```

**4. Seed helpers — fine-grained, return entities**
Reference data setup belongs in small composable helper functions, not a single monolithic `initXTestDatabase`. Each helper accepts `P` and the relevant repos, creates one layer of the dependency chain, and returns the created entities as a typed object. The caller is responsible for cleanup.

```typescript
// helper
async function seedCategory(repo: Repository<InventoryItemCategory>, P: string) {
    return repo.save({ name: `${P}-food-cat` });
}

// beforeAll
category = await seedCategory(categoryRepo, P);

// afterAll
await categoryRepo.delete(category.id);
```

#### HTTP tests
For assertions on status, body, headers or logged output, build the app with `createHttpTestApp(await get<Domain>TestingModule(), opts?)` from `src/test/http-test-app.ts`. It mirrors production through the shared definitions in `src/app.setup.ts`:

- `APP_CREATE_OPTIONS`: the Nest create options (`rawBody: true`, so `req.rawBody` holds the exact request bytes; `bufferLogs`). `main.ts` passes the same object to `NestFactory.create`.
- `setupApp`: pipe, filter, request-id middleware. The harness injects a `RecordingLogger` into the exception filter (`logger.logs`).
- `GLOBAL_GUARDS`: the global guards in run order (auth, role, throttler). `AppModule` registers them as `APP_GUARD`s through `globalGuardProviders()`. The harness applies a test instance for each key. `AuthGuard` is replaced by `TestUserGuard`, which uses `opts.user` (`() => TestUser`, read per request) instead of a JWT. The other guards are the real ones. Adding a guard to `GLOBAL_GUARDS` won't compile until the harness covers it.

The guards run by default. `opts.user` omitted means unauthenticated (401 except on `@Public()` routes). `TestUser` is `{ roles, userId? }`: `userId` becomes the caller's request-context `userId` and the request's `sub`. Set it in specs where a rule depends on who the caller is, like admin self-protection. `opts.guards: false` opts out of all guards, for specs that aren't about access control. `opts.beforeInit` runs just before `app.init()`.

#### What to test and what to skip

**Always test:**
- Business rule validation (validator specs) — existence checks, value constraints, duplicate name rules
- Create / update / delete entity lifecycle through the service
- Search and filter logic in `findAll` — assert your created entity appears in results, assert it's excluded when filtered out
- Echo-PUT revision rule (revision-tracked domains) — an update that echoes the stored entity writes no revision; a real change writes one whose change log carries the changed paths and added/removed/updated counts for a changed child array
- Parent → child full-set sync through the parent — rows created, updated by id and deleted when left out; `[]` clears them; row errors land at the right index (a missing array is a DTO-layer 400, one HTTP spec per contract rule, not per entity)
- Versioning — create returns version 1; an update with the current version returns the next; a stale version throws `VersionConflictException` and leaves the row untouched; a write outside `update` that touches the root or its children bumps it
- Validation exception propagation — one test per controller verifying the validator is wired correctly end-to-end
- `findOne` throws `NotFoundException` for a non-existent ID — one per service spec, use sentinel `9_999_999`
- Same-business edges — one rejection test per edge (a reference to a row in a second `seedBusiness` business), in the validator spec
- `businessId` immutability — one `IMMUTABLE_FIELD` test per business-partitioned entity on update
- Admin self-protection — one validator spec for removing your own `admin` role (`CONFLICTING_VALUES` on `roleIds`) and one HTTP spec for deleting yourself (400)

**Never write:**
- `it('should be defined')` — if DI fails every other test fails with a clearer error
- `findAll` count tests that compare `service.findAll()` length to `repo.find()` length — tests TypeORM, not your code
- `findAll` sortBy tests — sorting is configured in `ServiceBase`, not domain code; not worth testing per entity
- Controller tests that duplicate what the service spec already covers (findAll, findOne happy path, sortBy)

### Auth and roles

- Global guards (`AuthGuard` (JWT), `RoleGuard`, `ThrottlerGuard`) are listed once in `GLOBAL_GUARDS` (`src/app.setup.ts`) and registered as `APP_GUARD`s in `AppModule`.
- Use `@Public()` (`src/common/decorators/PublicLogin.ts`) on routes that should skip JWT verification.
- Use `@Roles(...roles)` on routes/controllers that require specific roles.
- There is no owner flag. A user holds a flat role set (`User.roles`, written as `roleIds` on the user's own `POST`/`PUT`); the JWT carries it as `roles: string[]` and `RoleGuard` admits a caller holding any one required role. `admin` is the top role: user writes, `POST`/`PUT /businesses`, `/locations`, and the Square connection and location-link routes are `@Roles(ROLE_ADMIN)`.
- An admin can't remove their own `admin` role (`VALIDATION_ERROR`, `CONFLICTING_VALUES` on `roleIds`) or delete their own account (400 `VALIDATION_ERROR`), so there is always an admin. Writers with no `userId` in the request context (CLI, seed) are exempt. The first admin comes from `npm run bootstrapAdmin` (`src/modules/users/CLAUDE.md`).

### Caching

`ReadControllerBase` caches `findAll` and `findOne` results for 60 s using in-memory `CacheModule`, in the cache of the service's own module (`ReadServiceBase.cacheManager`, property-injected; `CacheModule.register()` is per module). Every stored key is tracked: `findAll` keys per service prefix and invalidation scope, `findOne` keys per entity id (every caller-scope variant). **Invalidation lives in the service write path, not the controller:** after commit, `ServiceBase.create`/`update`/`remove` call `invalidateCache(ids)`, which drops the written entity's `findOne` keys and all of the service's `findAll` keys. So any write through the service (a route, Square ingest, a cron, another module) leaves no stale entry. A write outside `create`/`update`/`remove` (the order and menu item reverts, the recurrence cron, a count creating inventory item sizes) goes through the owning service's `bumpVersion`, which invalidates after commit, or calls its `incrementVersion` in-transaction and then its `invalidateCache` after the commit. A cross-module write goes through the owning module's service. Controllers never invalidate. The optional `businessId` filter is part of the `findAll` cache key. Cache lives in the container process; there is no shared external cache.
