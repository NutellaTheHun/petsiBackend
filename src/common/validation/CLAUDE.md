---
module: src/common/validation
last_reviewed: 2026-10-16
---

## Overview

`src/common/validation` is the runtime, business-rule layer of validation — distinct from the class-validator decorators on DTOs (which only check shape/type of a single incoming payload). Everything here operates on a `ValidatorIdentityBaseInterface`-shaped "identity" (an object with an optional `id`, resolved from a DTO) and often needs to consult the database (uniqueness, existence, cross-entity constraints), which class-validator decorators can't do cleanly. The five files in this directory are:

- **`validatator-helper.ts`** — `ValidatorHelper<TEntity, TDto, TIdentity>`, a stateless grab-bag of reusable business-rule checks (existence, uniqueness, numeric bounds, conditional/mutual-required fields, duplicate-detection, etc). This is the real "meat" of the directory; almost everything else exists to support it.
- **`validation-error.ts`** — `ValidationErrorMap`, the mutable error tree every check writes into, plus `ValidationErrorResponse`/`ValidationErrorPayload` (the client-facing shapes) and test helpers (`findValidationErrorResponseByPath`, `expectValidationErrorPayload`, `expectValidationErrorCode`, `expectValidationErrorSize`) used throughout `*.validator.spec.ts` suites.
- **`validation-error-codes.ts`** — the closed `ValidationErrorCode` union plus `VALIDATION_ERROR_CODE_LOGGED`, the fixed code → logged/not-logged table (see "Code vocabulary and classification"). Every error added anywhere must use one of these codes.
- **`validation-exception.ts`** — `ValidationException`, a plain `Error` subclass built from a `ValidationErrorMap`. It exposes `errors` (the client-facing `ValidationErrorResponse`, from `buildResponse()`) and `errorMap` (the source tree, with log-only context, read by the filter).

**DTO shape failures never reach this layer.** The global `ValidationPipe` (`src/app.setup.ts`) has a custom `exceptionFactory` that throws `DtoValidationException` (`src/common/exceptions/dto-validation-exception.ts`), which holds the raw class-validator errors and the DTO class name. `GlobalHttpExceptionFilter` maps it to 400 `code: 'INVALID_REQUEST'` with a generic message and `details: { fields }`, a flat, de-duplicated list of dotted paths with array indexes as segments (`orderedItems.2.quantity`, or `unknownProp` for whitelist violations). It logs one `warn` entry with `source: 'dto'`, `dto` (class name) and `constraints: [{ path, constraint }]`. Submitted values, `target` and constraint messages never reach the response or the log. DTO checks mirror the frontend's checks, so a shape failure is always a frontend bug. That's why it's logged and isn't mapped into the `ValidationErrorMap` tree.

How it's wired into the base-class hierarchy (`src/common/base`): every domain validator extends `ValidatorBase<T, I, C>`; child rows are validated by row functions the parent validator calls (e.g. `validateInventoryItemSizeRow`). `ValidatorBase`'s constructor instantiates a fresh `ValidatorHelper<...>()` and exposes it as `protected helper`, so every subclass calls checks as `this.helper.enforceXxx(...)`.

A validator receives the request plus a **context** (`ValidatorContext`): `{ stored }`, the stored entity on update (loaded by `ServiceBase.update` with its update relations, before validation) and nothing on create. `validate(dto, id, stored?)` runs one of two shapes:

- **Context shape:** the optional `loadContext(dto, { stored })` hook adds extra lookups (by default it returns the context unchanged). Then `validateRequest(dto, ctx)` builds `new ValidationErrorMap(ctx.stored?.id ?? 'root')` and threads it through `this.helper.enforceXxx(...)` and the child row validators (which attach `forRow` entries with `addChild`).
- **Identity adapter (temporary):** a validator that implements both `resolveIdentity(dto, id)` and `validateIdentity(identity, id)` runs those instead and ignores `stored`.

`validate` returns the non-empty map or `null`. `validateDto(dto, id, stored?)` returns `buildResponse()` (what validator specs assert on). `ServiceBase.create`/`update` throw `new ValidationException(errorMap)` when the map is non-null. `GlobalHttpExceptionFilter` (`src/common/exceptions/global-http-exception-filter.ts`) catches it and returns HTTP 400 with `code: 'VALIDATION_ERROR'` and `details.validationErrors` set to `exception.errors`. If the tree contains any logged code, it also writes one `warn` entry (see below). To bypass validation in a test, spy on `validate`, not `validateDto`.

Grepping `src/modules` confirms real adoption: `enforceExists` (16 files), `enforceUnique` (17 files), `enforcePositive` (10 files), `enforceValidSize` (4 files), `enforceConditionalRequired`/`enforceOnlyOne` (2 files each), `enforceMutualRequired`/`enforcePropertyState` (1 file each) — `enforceArrayNotEmpty`, `enforceNonNegative`, `enforceValueInList`, and `enforceNotInList` currently have zero call sites in `src/modules`.

**Key relationships:**
- `ValidatorBase` (`src/common/base/validator.base.ts`) owns the `ValidatorHelper` instance and the `loadContext`/`validateRequest` contract (or the adapter's `resolveIdentity`/`validateIdentity`); this directory only supplies the checks and the error-tree data structure, never the orchestration.
- `ValidationErrorMap` is the single mutable object passed by reference through an entire validation pass — from the root `validateRequest` (or the adapter's `validateIdentity`) down through every `ValidatorHelper.enforceXxx` call and every child row validator (`addChild`).
- `ServiceBase.create`/`update` and `GlobalHttpExceptionFilter` are the only consumers of `ValidationException`. Validators and `ServiceBase` never log; `GlobalHttpExceptionFilter` is the only component that decides whether a validation failure is logged.
- The test helpers in `validation-error.ts` are the standard way `*.validator.spec.ts` files assert on nested error trees (see `src/modules/roles/validators/role.validator.spec.ts`, `src/modules/orders/validators/order-container-item.validator.spec.ts`).

## Enforced Patterns

### Division between DTO and business validator

The DTO (class-validator) checks exactly what the frontend checks: presence, type, dropdown/enum membership (`@IsIn`/`@IsEnum`), and identifier format (`@IsPositive` on `*Id`/`*Ids`). Every rule about a value the user types — positivity, bounds, date ordering, matching a variable max — lives only in the domain validator and emits `OUT_OF_RANGE`. Never put `@IsPositive`/`@Min`/`@Max` on a user-typed field: it fires first and turns a field-level error into a generic `INVALID_REQUEST`. Don't repeat a DTO-enforced membership check in a validator; checks that combine several fields (occurrence type vs `templateOrderId`/`recurrenceSchedule`) stay in the validator as `INCONSISTENT_STATE`.

### Code vocabulary and classification

Each code tells the frontend what to show and tells the filter whether to log. When a rule doesn't fit cleanly, prefer `INCONSISTENT_STATE` if the frontend assembles the value (dropdowns, pickers, nested-item wiring) and `OUT_OF_RANGE`/`CONFLICTING_VALUES` if the user types it. `VALIDATION_ERROR_CODE_LOGGED` is typed `Record<ValidationErrorCode, boolean>`, so adding a code without classifying it is a compile error.

| Code | Logged | Meaning |
|---|---|---|
| `ALREADY_EXISTS` | no | uniqueness |
| `MISSING_PROPERTY` | no | a user-filled field is missing (incl. conditional requirements) |
| `OUT_OF_RANGE` | no | positivity, bounds, date ordering, quantity vs. a variable max |
| `CONFLICTING_VALUES` | no | cross-field conflicts the user can resolve |
| `REFERENCE_NOT_FOUND` | yes | a referenced row doesn't exist |
| `INVALID_REFERENCE` | yes | the referenced row exists but isn't valid here (size not offered, wrong category, wrong state) |
| `INCONSISTENT_STATE` | yes | combinations the frontend assembles that are inconsistent |
| `IMMUTABLE_FIELD` | yes | a change to a field the UI never exposes for editing |
| `DUPLICATE_ITEMS` | yes | duplicates in a nested collection (the UI prevents them) |
| `IN_USE` | no | removing a child row that other data depends on (e.g. a counted inventory size); the user can cause it by deleting a row in the UI. Goes on the parent's array field with the removed rows' db `ids`, since a removed row has no index |

Logged codes are anomalies: the user couldn't have caused them through the UI. For a `ValidationException` whose tree has any logged code, the filter writes one `warn` entry with `source: 'business'` and `errors: [{ path, code, fields, ids, indexes, value }]`, built by `ValidationErrorMap.collectLoggedErrors()`. It lists only logged errors. `path` is nested segments joined by `.`, and `''` for errors on the root entity: an index-keyed entry reads `prop[index]`, plus `(id=<db id>)` when the row has one (`orderedItems[1](id=5012).containerItems[0]`); a single nested object (no index) reads `prop`. `value` comes from the log-only context. A tree with only non-logged codes produces no filter log entry.

### Child entries: index keying

A child entry in the error tree identifies the row by its **position in the incoming array**, as received. Build it with `ValidationErrorMap.forRow(index, dbId?)`, where `dbId` is the row's `id` when it updates an existing child. The db id is log-only: it appears in the logged path and never in the response, which carries only `index` (`ValidationErrorResponse.index`). The root map has no index. `addChild` merges entries with the same index under a field (adopting a db id from whichever side has one), so a check that runs separately from the row validator lands on the same entry, and the list stays sparse: only failing rows appear.

Errors about several rows at once (colliding duplicates) carry their positions in `indexes`, never mixed with `ids` (`createValidationErrorPayload` throws if given both). Use `errorMap.addIndexesError(code, indexes, fields?)`, or `helper.enforceNoDuplicateRows(rows, key, field, errMap)`, which adds one `DUPLICATE_ITEMS` per colliding key with the rows' indexes (null keys skipped).

`addChild` throws on a child built with an id: `new ValidationErrorMap(id)` is for the root only. A single nested object (a count row's `newItemSize`, an order's `recurrenceSchedule`) is `new ValidationErrorMap()`, with neither index nor id.

Test helpers select row entries with `{ prop, index }`, or `{ prop }` for a single nested object (`findValidationErrorResponseByPath`, `expectValidationErrorPayload`, ...).

### Log-only context

`addError(code, ids?, fields?, logContext?)` accepts `{ value: string | number }`, the identifier that was checked. It's stored on the map's `errors` (`StoredValidationError`). `buildResponse()` strips it, so it never reaches `ValidationErrorResponse`/`ValidationErrorPayload` or the client. Only identifier values go here, never free text. `enforceExists`, `enforceValidSize` and `enforcePropertyState` attach the id they checked.

### Validators never throw for problems with incoming data

A `throw` inside a validator only signals a bug in the validator itself. A missing or invalid reference is a validation code, not a 404/`Error`. `enforceValidSize` and `enforcePropertyState` add `REFERENCE_NOT_FOUND` when the looked-up entity is missing.

### Helper checks

`ValidatorHelper` standardizes these business-rule categories, each returning a fixed `ValidationErrorCode`:

- **Existence** — `enforceExists` checks a foreign id exists via `repo.findOne({ where: { id } })` against the **database**, not any in-memory candidate list, and emits `REFERENCE_NOT_FOUND` (id as log-only context). `enforcePropertyState` also hits the DB: a missing entity adds `REFERENCE_NOT_FOUND`, and `entity[field] !== targetValue` adds `INVALID_REFERENCE`. Both go on the compared `field` (e.g. `type`), not the reference field, and the caller usually also runs `enforceExists`, so a missing id yields two `REFERENCE_NOT_FOUND` errors.
- **Business scope** — `enforceBusinessScope(identity, businessRepo, errMap)` checks a business-partitioned root entity's `businessId` (identity from `ValidatorBase.resolveBusinessScope`). On create, missing is `MISSING_PROPERTY` and unknown is `REFERENCE_NOT_FOUND` (id as context). On update, a different value is `IMMUTABLE_FIELD`. All go on field `businessId`. Update DTOs don't declare `businessId`, so over HTTP the pipe rejects it first (`INVALID_REQUEST`); the `IMMUTABLE_FIELD` path covers service-level callers.
- **Same-business references** — `enforceSameBusiness(businessId, refs, errMap)` takes the referencing row's business and a list of `{ field, repo, id }` (`SameBusinessReference`). It loads each repository's referenced rows in one query and adds `REFERENCE_NOT_FOUND` on `field` (id as context) for a missing row or one in another business, so another business's row looks the same as a missing one. Null ids are skipped, and a null `businessId` skips the whole check (the missing business is reported by `enforceBusinessScope`). A validator declares all its business-scoped references in **one** call. A child row with no business column compares against its parent's business; when the business comes from a sibling reference instead of a parent (`Label` takes its menu item's business), the validator checks the other reference against it, and an update that changes only the anchor reference checks it against the stored other one (see `LabelValidator`). Location-scoped rows (orders and their items, inventory counts and their items) have no business column; their validators compare against the business of the row's location, passed down to nested validators as `identity.businessId` (see `OrderValidator`, `InventoryAreaCountValidator`). Test one foreign-business rejection per edge in the validator spec, using a second `seedBusiness`.
- **Row ownership** — there is no helper: a parent validator checks each row `id` against the current children of the stored parent (`ctx.stored`) and reports `INCONSISTENT_STATE` (any `id` on create) or `INVALID_REFERENCE` (not a current child, in any business) at the row's index (see `src/common/base/CLAUDE.md` → "Parent → child write contract").
- **Uniqueness** — `enforceUnique` queries `repo.find({ where: { [field]: val } })` against the DB and adds `ALREADY_EXISTS` if any matching row's `id` differs from the identity's own `id`. This is an **exact-match, case-sensitive** database query (no normalization anywhere in this file or in call sites checked) — two names differing only in case both pass as "unique." The optional `scope` adds where conditions: `{ businessId }` for a business-partitioned root, or a relation path for a child row with no business column (`validateTemplateMenuItemRow` scopes `displayName` with `{ parentTemplate: { businessId, id: Not(templateId) } }`).
- **Value constraints** — `enforcePositive` (`> 0`) and `enforceNonNegative` (`>= 0`) emit `OUT_OF_RANGE`. `enforceValueInList` (dropdown-style membership) emits `INCONSISTENT_STATE`; `enforceNotInList` (a reserved/forbidden value) emits `CONFLICTING_VALUES`. `enforceValidSize` (a size id must appear in a foreign entity's array-valued relation) emits `INVALID_REFERENCE` (size id as context). If the foreign entity is missing, it emits `REFERENCE_NOT_FOUND` on the size `field` (foreign id as context). All of these **short-circuit to a no-op when the value is `null`/`undefined`**, so callers must gate optional-field checks themselves if "field is required" is also a rule (see `OrderMenuItemValidator` guarding `if (identity.quantity !== undefined)` before calling `enforcePositive`).
- **Conditional/mutual requirements** — `enforceConditionalRequired(identity, hinge, hingeValue, dependents, errMap)` requires all `dependents` be non-null/non-empty when `identity[hinge] === hingeValue` (emits `MISSING_PROPERTY` per missing dependent); used by `OrderValidator` to require `deliveryAddress`+`phoneNumber` when `fulfillmentType === 'delivery'`. `enforceMutualRequired(dto, mutuals, errMap)` requires a group of properties be all-present or all-absent (one `CONFLICTING_VALUES` listing every field in the group) — used in `recipe.valdiator.ts`. `enforceOnlyOne(identity, first, second, errMap)` requires exactly one of two properties populated (one `INCONSISTENT_STATE` on both fields, for both-populated and both-empty) — used in `InventoryAreaItemValidator`/`RecipeIngredientValidator` for "reference by nested-create OR by existing id, never both/neither."
- **Array integrity** — `enforceArrayNotEmpty` requires a non-empty array (`MISSING_PROPERTY`); duplicate rows are `enforceNoDuplicateRows`, which reports the colliding rows' `indexes` (see "Child entries").

**Contract a domain validator must follow to use these helpers correctly:**
1. Instantiate nothing — `this.helper` is already provided by `ValidatorBase`'s constructor; just call `this.helper.enforceXxx(...)`.
2. Create exactly one `ValidationErrorMap` per `validateRequest` (or the adapter's `validateIdentity`) call, `new ValidationErrorMap(ctx.stored?.id ?? 'root')` (adapter: `new ValidationErrorMap(id)`), and pass that same instance (by reference) into every helper call — helpers mutate it in place; they never return a new map. Child rows get their own `ValidationErrorMap.forRow(index, row.id)`, attached with `addChild`.
3. `errorMap.addError(code, ids?, fields?, logContext?)` throws synchronously if `fields` is passed as an empty array — never call `addError` with `fields: []`; omit `fields` entirely instead.
4. Walk each incoming child array in the order received (never sort or filter it first). A row validator writes into its own `forRow` map, and the parent attaches it with `addChild(field, rowErrors)` only when it's non-empty (see `validateInventoryItemSizeRow`).
5. Checks are async when they hit the DB (`enforceExists`, `enforcePropertyState`, `enforceUnique`, `enforceValidSize`) and synchronous otherwise. A DB check called without `await` races the rest of `validateIdentity` and can drop its error. There is no aggregate ordering or short-circuit: `validateIdentity` implementations run every applicable check regardless of whether an earlier one already failed, so a single field can accumulate multiple error codes in one response.
6. Helpers take no message parameter. The only per-error customization available is the fixed `ValidationErrorCode` plus optional `ids`/`fields` arrays and the log-only `logContext`.
7. `IMMUTABLE_FIELD` comes from `enforceUnchanged` (e.g. a location-scoped row's `locationId`) or `enforceBusinessScope` (`businessId`); `DynamicPropertyConfigValidator` still calls `errorMap.addError('IMMUTABLE_FIELD', ...)` directly. This is the sanctioned escape hatch: when a business rule doesn't fit an existing `enforceXxx`, add errors straight to the `ValidationErrorMap` with an existing code rather than inventing a new helper or a new code without updating `validation-error-codes.ts` (a new code must also be classified in `VALIDATION_ERROR_CODE_LOGGED`).

## Gotchas
