# Refactor brief 4: Other findings from the backend review

Grill me on these. For each one: should it be done, in what order, and how far should it go?

## Background

- NestJS + TypeORM + PostgreSQL bakery app with a base-class hierarchy in `src/common/base/` (see its `CLAUDE.md`). Each domain entity can have: create/update DTOs (+ 2 nested DTOs), builder, entity transformer, change detector, validator, validator identity interface, composer, service, controller. That's up to ~12 files per entity.
- In progress separately: tenancy removal → `Business` (brief 1), Square connections and links (brief 2), nested DTO redesign (brief 3).
- Not in production. The repo is lint-clean; tests hit a real Postgres database and run serially.

## Finding A: builders are dead code in production

- 30 `*.builder.ts` files (~3,200 lines) plus `BuilderBase` (`src/common/base/builder.base.ts`, a queue-based DTO→entity builder with `setPropById`/`setPropByName`/`setPropByFn`/...).
- They're registered as providers in module files, but **no service calls them**. Services build entities with `manager.create` in `createEntity`/composers. The only consumers are test seed utilities (e.g. `inventory-item-testing.util.ts`, `recipe-test.util.ts`, `user-test.util.ts`, `role-test.util.ts`, `menu-item-testing.util.ts`, `inventory-area-test.util.ts`).
- `src/modules/inventory-items/CLAUDE.md` already notes this.
- **Proposal:** replace what seeders need with plain seed helper functions (matching the root `CLAUDE.md`'s "fine-grained seed helpers" pattern), then delete all builders, `BuilderBase`, their provider registrations and their docs.
- To grill: does anything rely on builder-specific behaviour (e.g. name lookups via `setPropByName`) that the seeders would need to reproduce? Do this before or after brief 3 (both touch the same modules)?

### Finding A: resolved decisions (grilled 2026-11-29)

**Current state (re-checked after brief 3 landed):** 26 `*.builder.ts` files (~2,000 lines) plus `BuilderBase`. No service and no builder spec uses them. The only consumers are six test util classes: `InventoryItemTestingUtil`, `InventoryAreaTestUtil`, `MenuItemTestingUtil`, `RecipeTestUtil`, `UserTestUtil` and `RoleTestUtil`. In each, both the legacy fixed-name `init*TestDatabase(ctx)` methods (called only by `SeedService`, i.e. `npm run seedTestDb` and `seed.service.spec.ts`) and the prefix-based `seed*(P)` methods (called by ~109 specs) use builders. `label-testing.util.ts`, `order-testing.util.ts` and `template-testing.util.ts` already use `repo.create({...})` + `repo.save()` with no builders, which is the pattern to follow.

**Ordering:** after brief 3, which is complete.

1. **Keep the util classes.** Same injectable classes, same public method names, signatures and return types. Only each builder chain is replaced with `repo.create({...})` + `repo.save()`, the way `label-testing.util.ts` does it. No spec file changes. Converting the utils into free functions is out of scope (it would belong to Finding E, if done at all).
2. **Name lookups (`*ByName`, ~40 calls) become `repo.findOneByOrFail({ name, businessId })`**, scoped to the fixture business the util already knows. A missing row must still fail loudly (`EntityNotFoundError` replaces the builder's `REFERENCE_NOT_FOUND`, which nothing asserts on). This also fixes a hidden ambiguity: `setPropByName` filtered on name only, but since brief 1, names are unique only per `(businessId, name)` and the seed creates two businesses.
3. **Relations get loaded entities, never `{ id }` stubs.** The `*ById` builder methods loaded the related row and set the whole entity, and most of these relations have no FK id column. So a returned seed entity keeps its relations fully loaded (specs may read e.g. `item.category.name`). Pass the entity when the util already has it, otherwise load it with `findOneByOrFail({ id })`.
4. **Password hashing must be reproduced.** `UserBuilder.password()` hashed through `hashPassword`, so `UserTestUtil.seedUsers` must call `hashPassword` (`src/modules/auth/utils/hash.ts`) itself. This is the only builder behaviour that does more than set a field.
5. **Delete what only builders reach:** the `REFERENCE_NOT_FOUND` warn-log branch in `GlobalHttpExceptionFilter` (~L162–176), `'REFERENCE_NOT_FOUND'` in `ERROR_RESPONSE_CODES` (`error-response.dto.ts`) and `src/common/exceptions/error_constants.ts` (its other constants are unused). Checked: no spec depends on a top-level `REFERENCE_NOT_FOUND`. The filter spec's `REFERENCE_NOT_FOUND` tests go through the `VALIDATION_ERROR` tree, and its only hand-built `AppHttpException` uses code `'X'`. Swagger and frontend type regeneration stays in Finding H.
6. **`CLAUDE.md` edits are part of Finding A, not H.** **Explicit override: the do-task rule against editing `CLAUDE.md` from suggestions without asking the user does not apply to these edits; they are a requirement of this finding.** Remove or rewrite every builder mention: `src/common/base/CLAUDE.md` (hierarchy diagram, `BuilderBase` section, "base classes don't log" line, queueing gotcha), `src/common/exceptions/CLAUDE.md` (the three `BuilderBase`/`REFERENCE_NOT_FOUND` passages and the `error_constants.ts` bullet), `src/common/validation/CLAUDE.md` (~L68), `src/modules/users/CLAUDE.md` (stack list, `UserBuilder.password()` hashing note, "`UserBuilder` internals" mention), `labels`, `inventory-items`, `inventory-areas`, `recipes` and `roles` `CLAUDE.md`. Mentions in passing get rewritten (e.g. "services, builders, validators only throw" → "services, validators only throw"). `QueryBuilder` / `change-log-builder` mentions are unrelated and stay.

**Tasks (each ends with `npm run lint`, `npm run build` and the full `npm run test` green):**

1. **Swap the six utils** to `repo.create/save` per decisions 1–4. The builders stay in place, so the unchanged suite shows behaviour is the same. Also run `npm run seedTestDb` **twice** against the test database: the second run must skip every existing row without errors (it's the only path that runs the old `init*` methods against data that already exists).
2. **Delete:** the 26 builders, `src/common/base/builder.base.ts`, every builder provider and export in module files and testing modules, plus decision 5's dead code. Acceptance: the build is clean and `grep -rn "Builder\b" src`, excluding `QueryBuilder`, is empty.
3. **Docs:** the `CLAUDE.md` edits in decision 6.

**Found while grilling, tracked separately:** Finding I (seeded manager/staff accounts are stored with plaintext passwords).

## Finding B: a bad id in an order item probably returns a 500 (not verified)

- `OrderMenuItemValidator.resolveIdentity` (`src/modules/orders/validators/order-menu-item.validator.ts` ~L76–80) loads the menu item and throws a plain `Error('MenuItem not found')` if it's missing. That's **before** `validateIdentity`'s `enforceExists('menuItem')` runs.
- So an order with a non-existent `menuItemId` probably comes back as an opaque 500 instead of a 400 `VALIDATION_ERROR`.
- To grill: confirm with an HTTP spec. Audit every `resolveIdentity` for the same pattern (DB lookups that throw). The general fix is a rule that `resolveIdentity` never throws for user-supplied ids; it records the missing reference and lets `validateIdentity` report it.

## Finding C: `sizes: []` never clears inventory item sizes

- `InventoryItemService.updateEntity` only recomposes sizes `if (dto.sizes?.length)` (`src/modules/inventory-items/services/inventory-item.service.ts:93`), so an empty array is a silent no-op.
- Fixed naturally by brief 3's single `syncChildren` helper. Decide whether to hot-fix it now or wait.

## Finding D: the validator identity layer

- 33 validators, 31 identity interfaces. Flow: `resolveIdentity(dto, id)` → identity object (DB lookups + `instanceof` checks across up to 4 DTO classes) → `validateIdentity(identity)`. Nested validators go through `validateNestedIdentity` and `NestedValidatorBase`.
- With brief 3 (one child DTO, no create/update split), much of the identity mapping is just copying fields.
- **Proposal (low priority, last):** validators take the DTO plus a small pre-loaded context (existing entity, referenced rows) instead of a separate identity type.
- To grill: is the identity layer pulling its weight anywhere (e.g. Square ingest validating mapped orders)? What's the risk to the `ValidationErrorMap` tree and `src/common/validation/CLAUDE.md`'s DTO-vs-business-validator split?

## Finding E: too many files per entity

- After A, the brief 3 changes and D, a typical entity drops from ~12 files to roughly: create/update DTOs (or one child DTO), entity transformer, change detector, validator, service, controller.
- To grill: are entity transformers (25 `*.transformer.ts`, entity → update DTO, used by change detectors/tests) still needed after the DTO redesign? Should simple lookup tables (vendor, package, categories) share a generic validator, change detector and controller instead of one each?

## Finding F: feature flags after tenancy removal

- `TenantFeature` disappears with tenancy (brief 1). What remains is `RoleFeature` + `FeatureGuard` + `@RequiresFeature` + `effective-features.resolver.ts` + a `features[]` JWT claim. Roles and `@Roles` already gate routes.
- To grill: keep feature flags (per role? per business?) or remove the whole module and the `FeatureGuard` entry in `GLOBAL_GUARDS` (the HTTP test harness has to cover every global guard)?

## Finding G: standalone child endpoints

- Child controllers keep live `DELETE` routes (and `findAll`/`findOne` with their own caches) while writes go through the parent. `InventoryItemSizeController.remove` manually invalidates two other services' caches.
- To grill: does the frontend need any standalone child routes, or should children be read only through their parent's response?

## Finding H: final cleanup

- Regenerate `swagger.json` and the frontend types (`npm run generate:types`) once at the end of the refactor, not per brief.
- Rewrite the `CLAUDE.md` files that describe removed concepts (tenancy, builders, composers, nested DTOs).

## Finding I: seeded manager and staff accounts can't log in (found while grilling A)

- `SeedService.seedUserTestDb` (`src/modules/seed/seed.service.ts` ~L349, ~L361) creates the `manager` and `staff` users with `userRepo.save({ name, password: 'manager' | 'staff' })`, which stores the passwords **in plaintext**.
- `AuthService` checks passwords with `isPassHashMatch` (`bcrypt.compare`), so neither account can log in after `npm run seedTestDb`. The owner is fine because it goes through `bootstrapOwner` → `UserService`, which hashes.
- Fix: hash with `hashPassword` (`src/modules/auth/utils/hash.ts`) before saving, or create both through `UserService` as the owner is. An already-seeded database keeps the plaintext rows, because the seed skips existing names, so re-seeding also has to fix or recreate them.
- Independent of Finding A; it can land on its own.
