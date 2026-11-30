---
module: src/modules/settings
last_reviewed: 2026-11-16
---

## Overview

One entity, `Setting`: a named configuration value. A row with `businessId: null` is the **global default** for its `name`. A row with a `businessId` is that business's **override** (nullable FK to `Business`, `onDelete: 'RESTRICT'`). There is no location layer. The keys and their value types live in `SETTING_KEY_REGISTRY` (`utils/setting-key.registry.ts`): `defaultTimezone`, `taxRate`, `orderNumberPrefix`. `value` is always stored as text and goes through `serializeSettingValue`/`deserializeSettingValue` only.

`SettingsService` extends plain `ServiceBase`: rows aren't scoped to the caller and the cache scope is the default constant. Effective values resolve **location → its business → that business's override, else the global default**:
- `getEffectiveSettings(locationId?)` powers `GET /settings/effective?locationId=`. It returns the global defaults with the location's business overrides merged in (`isOverridden: true` where an override applies). It checks the caller's location scope itself (owner, or `locationId` in the request context's `locations`, else `ForbiddenException`). With no `locationId` it returns just the global defaults.
- `getString`/`getNumber`/`getBoolean`/`getJson(name, locationId?)` are the typed accessors for other backend code. They're trusted internal calls and don't check the request's location scope. An unknown `locationId` is a `NotFoundException`.

Routes (`/settings`): `POST`, `PUT :id` and `DELETE :id` are owner-only (`@UseGuards(OwnerGuard)`). `GET` and `GET :id` (raw rows) need `@Roles(ROLE_ADMIN)` at some location. `GET effective` takes staff, manager or admin at the requested location (`@LocationScope('query', 'locationId')`). Only the owner gets past the scope with no `locationId`. `findAll` accepts the generic `businessId` filter, which matches overrides only (global rows have a null `businessId`).

## Enforced Patterns

- **Every registered key has exactly one global default.** `SETTING_GLOBAL_DEFAULTS` (in the registry, typed so a new key without a default fails to compile) holds the starting values. `SettingsService.onApplicationBootstrap` calls `ensureGlobalDefaults()`, which inserts any missing global row (`INSERT … ON CONFLICT DO NOTHING`) and never touches existing values. `remove` rejects a global default with a 400 `AppHttpException` `SETTING_GLOBAL_DEFAULT_REQUIRED`; business overrides can be removed, and that business then falls back to the global default.
- **Uniqueness is two partial unique indexes**: `UQ_setting_global_name` (`name` where `businessId IS NULL`) and `UQ_setting_business_name` (`(businessId, name)` where `businessId IS NOT NULL`). `SettingValidator` mirrors them with `enforceUnique(name, …, { businessId: identity.businessId ?? IsNull() })` (`ALREADY_EXISTS` on `name`). Use `IsNull()`, not `null`, in TypeORM `where` for the global case.
- **`name` and `businessId` are immutable.** `SettingDto` (one DTO for `POST` and `PUT`) requires both, with `businessId` `null` for the global default. On update an echo passes and a change is `IMMUTABLE_FIELD`, compared directly against `ctx.stored` (not `enforceUnchanged`, which skips nulls). The other rules use the stored values. On create, a non-null `businessId` must exist (`REFERENCE_NOT_FOUND`). Build requests with `settingToDto`.
- **Specs never seed a global default.** They share one row per name across the whole test database. Call `ensureGlobalDefaults()` in `beforeAll` (an HTTP spec's `app.init()` already runs it) and read the current row with `SettingTestUtil.getGlobalDefault(name)`. Assert against its stored value, never a hard-coded one. Seed only overrides, for the spec's own businesses (`seedSetting(businessId, …)`), and delete them before the business.

## Gotchas

- 2026-11-16 — Rows left over from the pre-business model (one default per name per old partition) make the `UQ_setting_global_name` index impossible to create, so the test DB's schema sync fails. The test DB's old `setting` rows were deleted once. Production has no `synchronize` and no migrations, so it needs the same cleanup before this schema goes live.
