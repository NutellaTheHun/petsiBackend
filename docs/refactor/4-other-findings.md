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

### Finding B: resolved (checked 2026-11-29)

**Resolved by brief 3** (`7201fd6e`, nested-child-dto-redesign task 9). Nothing left to do.

- `order-menu-item.validator.ts` and its throwing `resolveIdentity` are gone. Order item rows are validated by `validateOrderMenuItemRow` (`src/modules/orders/utils/order-item-rows.ts`), called from `OrderValidator.validateIdentity`.
- `OrderValidator.resolveIdentity` no longer looks up menu items, and its lookups use `findOne` (null on a miss). A missing `menuItemId` or `containedMenuItemId` is reported as `REFERENCE_NOT_FOUND` at `orderedItems[i]` through `enforceSameBusiness`/`enforceExists`, which is a 400 `VALIDATION_ERROR`.
- Audit: no file that implements `resolveIdentity` contains a `throw` or an `*OrFail` call. The `throw new Error`s in `rrule.util.ts` (`parseRruleString`) only run on stored data, never on request input.
- Coverage: `order.same-business.validator.spec.ts` (a menu item of another business takes the same not-found path). There's no HTTP spec with a truly nonexistent `menuItemId`.
- Minor leftover (optional): with a nonexistent `menuItemId` and an existing `sizeId`, `enforceValidSize` (`validatator-helper.ts` ~L350) adds a second `REFERENCE_NOT_FOUND` on `size` whose value is the menu item's id. Still a 400, only misleading.

### Finding B leftover: resolved (grilled and fixed 2026-12-15)

- **One error per bad reference.** `enforceValidSize` takes a new `parentField` and skips when the size field or the parent field already has an error on the map (new `ValidationErrorMap.hasErrorOn(field)`, direct errors only). It also returns silently when the parent row doesn't exist, so it never emits `REFERENCE_NOT_FOUND`, only `INVALID_REFERENCE`. Callers run the parent's and size's existence or same-business checks first (all four already did).
- This also removes the extra `INVALID_REFERENCE` a foreign (other-business) parent or size used to get. Three specs went from 2 errors to 1 (menu item container line ×2, recipe sub-category).
- Tests: `validatator-helper.valid-size.spec.ts` (new), `hasErrorOn` in `validation-error.spec.ts`, and an order validator test where a nonexistent `menuItemId` (`9_999_999`) with a real size is exactly one `REFERENCE_NOT_FOUND` on `orderedItems[0].menuItem`.

## Finding C: `sizes: []` never clears inventory item sizes

- `InventoryItemService.updateEntity` only recomposes sizes `if (dto.sizes?.length)` (`src/modules/inventory-items/services/inventory-item.service.ts:93`), so an empty array is a silent no-op.
- Fixed naturally by brief 3's single `syncChildren` helper. Decide whether to hot-fix it now or wait.

### Finding C: resolved (checked 2026-11-29)

**Resolved by brief 3** (`81c4c81f`, nested-child-dto-redesign task 3, inventory item sizes pilot). No hot-fix was needed.

- `updateEntity` now calls `syncSizes` whenever `dto.sizes !== undefined`, so `[]` deletes every size and an omitted array leaves them alone.
- Covered by `inventory-item.service.spec.ts` ("deletes every size on `sizes: []`"), `inventory-item.sizes.http.spec.ts` (after a PUT with `sizes: []` the size returns 404), `inventory-item.validator.spec.ts` (`sizes: []` passes validation when no size has been counted) and `inventory-item.in-use.service.spec.ts` (`sizes: []` on an item with counted sizes is `IN_USE`).

## Finding D: the validator identity layer

- 33 validators, 31 identity interfaces. Flow: `resolveIdentity(dto, id)` → identity object (DB lookups + `instanceof` checks across up to 4 DTO classes) → `validateIdentity(identity)`. Nested validators go through `validateNestedIdentity` and `NestedValidatorBase`.
- With brief 3 (one child DTO, no create/update split), much of the identity mapping is just copying fields.
- **Proposal (low priority, last):** validators take the DTO plus a small pre-loaded context (existing entity, referenced rows) instead of a separate identity type.
- To grill: is the identity layer pulling its weight anywhere (e.g. Square ingest validating mapped orders)? What's the risk to the `ValidationErrorMap` tree and `src/common/validation/CLAUDE.md`'s DTO-vs-business-validator split?

## Finding E: too many files per entity

- After A, the brief 3 changes and D, a typical entity drops from ~12 files to roughly: create/update DTOs (or one child DTO), entity transformer, change detector, validator, service, controller.
- To grill: are entity transformers (25 `*.transformer.ts`, entity → update DTO, used by change detectors/tests) still needed after the DTO redesign? Should simple lookup tables (vendor, package, categories) share a generic validator, change detector and controller instead of one each?

### Findings D and E: resolved decisions (grilled 2026-11-29)

**Approach:** D and E are done together, through a **full-entity PUT contract**. Once a request always carries the whole editable entity, the identity layer only has to load stored context, and create and update can share a DTO.

**Current state:** change detectors are already gone. 18 of 27 update DTOs already have no optional fields. The remaining nine have optional nullable scalars (order, location, inventory item, menu item, user), optional child arrays, and the special cases below. No entity has a version column. 24 identity interfaces and 27 entity transformers exist. Production code only uses the transformers through Square ingest's staff-item echo (`orderMenuItemToRowDto`). The current hybrid is also buggy: identities copy only what the DTO sent, so cross-field rules miss stored values. For example, `enforceConditionalRequired` on a delivery order PUT that leaves out an unchanged `deliveryAddress` appears to return `MISSING_PROPERTY` (not verified by a spec).

#### The contract

1. **Every `PUT` route takes the full entity.** That's every `ServiceBase` PUT plus `PUT /report-definitions/:id`. Square's `PATCH` command routes are out of scope.
2. **Child arrays are required.** The array is still the full set (no `id` creates, an `id` updates, a missing row is deleted, `[]` deletes all), but leaving the array out is now a 400 `INVALID_REQUEST`, not "leave alone". The same goes for nested arrays (e.g. `containerOrderMenuItems`).
3. **Nullable fields are strict, on create and update.** The field must be present, and `null` clears it. A shared `@Nullable()` decorator means "required; when not null, run the other validators". Leaving the field out is a 400 `INVALID_REQUEST`. A single nullable child (`recurrenceSchedule`) follows the same rule.
4. **One exception: `password` is write-only.** It's required on `POST /users`, and optional on `PUT` where leaving it out means unchanged. It's documented as the only field of this kind. `isOwner` becomes required, and the existing rule (an echoed value passes, a non-owner's change is `IMMUTABLE_FIELD`) needs no change.

#### Optimistic concurrency

5. **A plain integer `version` column**, not `@VersionColumn`, on every root entity with a PUT route. It starts at 1 on create. Children carry no version: their parent's version covers them. Responses include `version`. The PUT body requires `version`. It's declared optional in the shared DTO, and `ControllerBase.update` and the internal `update` callers reject a missing one with 400 `INVALID_REQUEST`. It's a body field, not `If-Match`.
6. **The check is an atomic compare-and-set.** `ServiceBase.update` runs `UPDATE … SET version = version + 1 WHERE id = :id AND version = :sent` as the first statement in the update transaction. If no row is affected, the result is 409 with a new `VERSION_CONFLICT` code (added to `ERROR_RESPONSE_CODES` and the exception filter). An echo PUT bumps too, and no change detection is added.
7. **Any write to a versioned root or its children bumps the root's version**, through a shared `bumpVersion(manager, Entity, id)` helper:
   - `revertToRevision` (orders and menu items) bumps without a check, since there's no request body.
   - The recurrence cron moving a template's `fulfillmentDate` forward (`order-recurrence.service.ts` ~L268) bumps.
   - An inventory count creating a size bumps the **inventory item's** version, through `InventoryItemService`.
   - Cloned occurrences are creates and start at 1.
   - The occurrence `MODIFIED` promotion is inside an update and is already covered.
8. **Internal callers pass the version they loaded, with no bypass.** This covers Square ingest, cancel and line conversion, and `bootstrap-owner`. On `VERSION_CONFLICT` the caller reloads and retries once. If that fails too, ingest leaves it to Square's redelivery (non-2xx) and re-sync. This fixes the current race where ingest's echo of staff items deletes an item staff added in between. `squareSystemWriter` keeps its current meaning (it may change Square-owned fields) and does not skip the version check.
9. **Revision history is unaffected.** **`version` never goes into a snapshot** (`orderToSnapshotV*`, `menuItemToSnapshotV3`), so a bump alone never makes `diffSnapshots` non-empty, and an echo PUT still writes no revision.
10. **Cache invalidation moves into the write path.** `ServiceBase.create`, `update` and `remove` and `bumpVersion` invalidate the entity's `findOne` key and the service's `findAll` keys after commit. A cross-module bump goes through the owning service, because `CACHE_MANAGER` is per module. `ControllerBase`'s invalidation and the manual calls in the revert routes are removed. Otherwise a write outside a controller (Square, cron, count) would leave a stale cached `version`, and every PUT would get a 409 for up to 60 s.

#### Orders

11. **Square-linked orders keep the field-level split** (`.claude/skills/square/SKILL.md` → "Ownership of imported orders"). A full PUT on a `linked` order must echo the Square-owned fields and items, and the Petsi-owned ones (category, `isFrozen`, `note`, `fulfillmentContactName`, staff items) may change. `squareOwnershipViolations` loses its "undefined means not sent" branch and compares every field by value.
12. **`status` is a required client field.** Cancelling is a PUT with `CANCELLED`. Square cancel becomes `{ ...orderToDto(order), status: CANCELLED }` with the loaded version.
13. **Recurrence fields are server-managed.** The client sends only `recurrenceSchedule` (required, nullable, includes `startDate`). The service derives:
    - `occurrenceType`: `TEMPLATE` when there's a schedule, `null` otherwise, and `OCCURRENCE` only from the cloner.
    - `recurrenceDate`: a template's comes from `recurrenceSchedule.startDate`, and an occurrence's from the cloner.
    - `occurrenceState` and `templateOrderId`: set by the cloner and the `MODIFIED` promotion.

    These four leave the DTOs and are read-only in responses. The validator's template/occurrence `INCONSISTENT_STATE` checks are deleted. An occurrence is cancelled with `status: CANCELLED`, and the unused `OCCURRENCE_STATES.CANCELLED` is dropped.
14. **A `linked` Square order can't become recurring.** A non-null `recurrenceSchedule` on an order with a `linked` order link is `INCONSISTENT_STATE` on `recurrenceSchedule`. It reuses the order-link lookup `squareOwnershipViolations` already does. `detached` orders may become templates.

#### Validators (Finding D)

15. **`ServiceBase.update` loads first, then validates.** It runs `findOne(id, getUpdateDiffRelations())` (404 and location scoping before any validation), then `validator.validate(dto, { stored })`, then the transaction (compare-and-set, `updateEntity`, `save`). Validating outside the transaction stays safe because of the compare-and-set together with rule 7.
16. **The new validator shape is `validate(dto, ctx)`.** `ctx` is `{ stored: Entity | null }`, where `null` means create. An optional per-validator `loadContext(dto, ctx)` adds what the stored tree doesn't cover: Square link and line ids, in-use counts, the location's business on create. `validateIdentity` becomes `check(dto, ctx)`. Deleted: `resolveIdentity`, the identity interfaces, `resolveBusinessScope`'s extra query, and the re-queries of stored state. `ValidationErrorMap` and the DTO-versus-business-validator split in `src/common/validation/CLAUDE.md` don't change.

#### Files per entity (Finding E)

17. **One DTO per entity for both `POST` and `PUT`.** Immutable fields (`businessId`, `locationId`) are required on both. On update an echoed value passes and a change is `IMMUTABLE_FIELD` (`enforceBusinessScope`). The 27 update DTOs are deleted. The only exception is `CreateUserDto extends UserDto`, which makes `password` required.
18. **The transformers stay as the canonical entity-to-DTO mapping**, renamed `xToDto`, one per entity with a PUT route, including `version`. Child `xToRowDto` functions stay. Internal writers build DTOs only through these, so the hand-built partial DTOs (Square cancel's `{ status }`, ingest's `orderFields(plan.fields)`) go away. Transformers for entities with no PUT route are deleted. GET still returns the entity shape (relation objects), so the frontend maps the response to the DTO itself.
19. **The six named lookups get generic classes:** inventory item category, package and vendor; menu item category and size; order category. `NamedLookupValidator<T>` (business scope plus unique `(businessId, name)`) and `NamedLookupService<T>` replace the near-identical copies, and each subclass keeps only DI wiring and its service name (for cache keys). DTO classes stay per entity (Swagger and frontend types need distinct schemas), and so do controllers (no controller factory or mixin). `label-type` and `role` stay custom.
20. **Report definitions** get the strict full DTO and `version`, checked with a conditional update in `ReportDefinitionService`. Moving them onto `ServiceBase` or adding a validator is out of scope.

#### Tasks (each ends with `npm run lint`, `npm run build` and the full `npm run test` green)

1. **Shared infrastructure, no behaviour change:**
   - the `@Nullable()` decorator
   - the `version` column, compare-and-set and `bumpVersion`
   - `VERSION_CONFLICT` (409)
   - load-first `update`
   - the new `ValidatorBase` shape, with an adapter so `resolveIdentity` validators keep working
   - cache invalidation in the write path (rule 10)
2. **Pilot: inventory item.** One DTO, `inventoryItemToDto`, the new validator, required `sizes`, the count bumping the item's version, and specs converted.
3. **The six named lookups** onto the generic validator and service.
4. **The rest of the catalog and global entities:** menu item (with the revert bump and the echo-PUT rule), recipe and recipe category, template, label and label type, inventory area and count, location, user (`password` exception), role, business, setting, dynamic-property config, report definition.
5. **Orders:**
    - the field split (rules 12–13) and the `linked` recurrence block (rule 14)
    - the revert bump and the cron bump
    - Square cancel, ingest and conversion moved to `orderToDto` with the loaded version and one retry
6. **Cleanup:**
    - remove the adapter and any remaining identity interfaces
    - **`CLAUDE.md` edits are part of this finding, not H.** Rewrite every passage that describes partial top-level updates, omitted-array "leave alone", identities and `resolveIdentity`, separate create and update DTOs, or the old update order. This covers the root `CLAUDE.md` ("Parent → child writes", "Validation layers", "Caching", "Revision history") and `src/common/base`, `src/common/validation`, `orders`, `users`, `inventory-items`, `inventory-areas` and `revision-history` `CLAUDE.md`, plus the Square skill's ownership section if needed.

Swagger and frontend type regeneration stays in Finding H. Finding G (standalone child endpoints) is untouched.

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

### Finding I: resolved (grilled and fixed 2026-12-15)

- **Hashed directly**, not through `UserService`: `ensureSeedUser(userRepo, name, password)` (`src/modules/seed/utils/seed-user.util.ts`) creates a missing user with `hashPassword`, and both accounts use it.
- **Repaired in place:** an existing row whose password isn't a bcrypt hash (`$2a$`/`$2b$`/`$2y$`) is re-hashed and saved; a hashed row is left alone, so a second seed run still writes nothing.
- Tests: `seed-user.util.spec.ts` (create hashed, re-run leaves the hash unchanged, plaintext row repaired), and `seed.service.spec.ts` checks `manager` and `staff` pass `isPassHashMatch` after the full seed.
