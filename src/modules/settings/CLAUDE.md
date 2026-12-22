---
module: src/modules/settings
last_reviewed: 2026-12-22
---

## Overview

One entity, `Setting`: a named configuration value. The rows are **one fixed set**, exactly one per key in `SETTING_KEY_REGISTRY` (`utils/setting-key.registry.ts`): `defaultTimezone`, `taxRate`, `orderNumberPrefix`. There is no business or location layer and no override. `value` is always stored as text and goes through `serializeSettingValue`/`deserializeSettingValue` only.

`SettingsService` extends plain `ServiceBase`. Rows aren't scoped to the caller, and the cache scope is the default constant. `getString`/`getNumber`/`getBoolean`/`getJson(name)` are the typed accessors for other backend code. An unregistered name is a 400 `UNREGISTERED_SETTING_KEY`, and the wrong accessor for the key's type is a 500 `SETTING_TYPE_MISMATCH`.

Routes (`/settings`): `GET` and `GET :id` take every role (class-level `@Roles(ROLE_STAFF, ROLE_MANAGER, ROLE_ADMIN)`). `PUT :id` is `@Roles(ROLE_ADMIN)`. There is no `POST`, `DELETE` or `effective` route. The controller extends `ReadControllerBase` and declares its own `PUT`, because `ControllerBase` would route an inherited `POST` and `DELETE`. `findAll` takes no `businessId` filter.

## Enforced Patterns

- **The registry fixes the rows.** `SETTING_DEFAULTS` (in the registry, typed so a new key without a default fails to compile) holds the starting values. `SettingsService.onApplicationBootstrap` calls `ensureGlobalDefaults()`, which inserts any missing row (`INSERT … ON CONFLICT DO NOTHING`) and never touches an existing value. To add a key, add it to the registry and to `SETTING_DEFAULTS`, and the next boot creates its row. `remove` always throws a 400 `AppHttpException` `SETTING_REQUIRED`. `create` stays only for the base's contract: the validator rejects a second row for a name with `ALREADY_EXISTS`.
- **`name` is unique** (`UQ_setting_name`) and **immutable**. `SettingDto` is the `PUT` body. `name`, `value` and `version` are all required. An echoed `name` passes, and a changed one is `IMMUTABLE_FIELD`. The other rules use the stored name. The value must match the key's registered type (`INCONSISTENT_STATE` on `value`). Build requests with `settingToDto`.
- **Specs never seed a setting.** The rows are shared by the whole test database. Call `ensureGlobalDefaults()` in `beforeAll` (an HTTP spec's `app.init()` already runs it), read the current row with `SettingTestUtil.getByName(name)`, and assert against its stored value, never a hard-coded one. A spec that changes a value restores it afterward.

## Gotchas

- 2026-11-16 — Rows left over from an older model (more than one row per name) make the unique index on `name` impossible to create, so the test DB's schema sync fails. Delete the duplicates once. Production has no `synchronize` and no migrations, so it needs the same cleanup before this schema goes live.
- 2026-12-22 — Removing `create`/`remove` from a `ControllerBase` subclass doesn't remove their routes, because Nest still routes the inherited decorated methods. Settings now extends `ReadControllerBase` and declares only its `PUT` (see `src/common/base/CLAUDE.md`).
