---
module: src/modules/roles
last_reviewed: 2026-11-19
---

## Overview
Manages `Role` entities (e.g. `admin`, `manager`, `staff` — constants in `utils/constants.ts`) that gate access to endpoints across the app. `Role` is global: no business column, and `@Unique(['name'])` — one `admin`/`manager`/`staff` row each. Users hold roles as a flat set (`User.roles`, owned by `src/modules/users`); `Role` has no inverse relation. Beyond the standard CRUD stack (entity, DTOs, service, validator, controller), this module also owns `RoleGuard`, which is registered globally as an `APP_GUARD` in `AppModule` alongside the JWT `AuthGuard`. The `@Roles(...)` decorator (`src/common/decorators/PublicRole.ts`) attaches required-role metadata to a route/controller; `RoleGuard` reads that metadata via `Reflector` and checks it against `request.user.roles` (the JWT's flat role claim — see `src/modules/auth/CLAUDE.md`), allowing the request through if no metadata is present.

## Enforced Patterns
- `RoleService extends` plain `ServiceBase`; `findAll`/`findOne` are unscoped and the cache scope is the base's constant.
- Role name uniqueness is global: `RoleValidator.validateRequest` calls `helper.enforceUnique(...)` (unscoped), which produces the user-facing `ALREADY_EXISTS`. `@Unique(['name'])` is the DB-level backstop. Code that seeds the standard roles outside the service (the seed) must find-or-create by name, never insert blindly.
- `RoleController` is class-level `@Roles(ROLE_ADMIN)` — every route on this controller requires the `admin` role via `RoleGuard`, not just specific endpoints. There's no per-route role override in this controller; if a route here needs different access, use `@Roles(...)` on that method to override the class-level metadata (route-level metadata wins via `getAllAndOverride`).
- `RoleTestUtil.seedRoles(P)` creates prefixed throwaway roles (`${P}-role-a/b/c`), per the repo-wide atomic-test pattern; delete them with `deleteRoles(roles)`. Because roles are global, `RoleService.findAll()` sees every role in the shared test DB: a spec asserting its own row appears should page from just before it (`cursor: String(roles[0].id - 1)`) rather than rely on the first default page.
- `RoleGuard`: no required roles means pass; otherwise the caller must hold at least one of the required roles in the token's flat `roles` claim. There is no owner bypass. A missing `request.user` or `roles` claim is denied. There is no location check.

## Gotchas
