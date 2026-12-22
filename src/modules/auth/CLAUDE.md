---
module: src/modules/auth
last_reviewed: 2026-11-15
---

## Overview

`src/modules/auth` implements username/password login and JWT issuance for the whole application. It is a small module: `AuthController` exposes a single `POST /auth/login` endpoint, `AuthService` validates credentials and mints the token, `AuthGuard` is the global gatekeeper wired in `AppModule`, and `utils/hash.ts` wraps bcrypt for password hashing.

**Login flow** (`AuthController.signIn` → `AuthService.signIn`):
1. `AuthController.signIn` is decorated `@Post('login')` and `@Public()` (from `src/common/decorators/PublicLogin.ts`) so the global `AuthGuard` lets the request through without a token. It passes only the body's `username` and `password` on.
2. `AuthService.signIn(username, rawPass)` loads the `User` with its `roles` via `userRepo.findOne({ where: { name: username }, relations: { roles: true } })`: usernames are globally unique.
3. The raw password is compared against the stored bcrypt hash with `isPassHashMatch` (`utils/hash.ts`). Any failure (unknown user or bad password) throws `UnauthorizedException('Invalid username or password')` — the message is intentionally identical in every case so the endpoint doesn't leak whether a username exists.
4. On success it takes the role names from `User.roles`, the user's flat role set (written through the user's own `POST`/`PUT` as `roleIds`).
5. The JWT payload (`JwtPayload`) is `{ sub: user.id, username: user.name, roles: string[], isOwner: user.isOwner }` and nothing else (plus the JWT's own `iat`/`exp`), signed with `this.jwtService.signAsync(payload, { expiresIn: '1hr' })`. There is no `locations` or `features` claim: the flat `roles` alone gate routes. `auth.service.spec.ts` pins the exact claim set.
6. The response (`AuthResponseDto`) returns `{ access_token, roles }`, where `roles` is the same role-name list, a rendering-only field. The actual authorization decision is always made from the verified JWT's `roles`/`isOwner`, never from this response body.

**Token verification / guard**: `AuthGuard` is registered globally via `APP_GUARD` in `src/app.module.ts`. On every request it:
- Checks `IS_PUBLIC_KEY` metadata via `reflector.getAllAndOverride`; if true, returns `true` immediately, skipping verification entirely.
- Otherwise extracts the bearer token from the `Authorization` header, and if missing throws `UnauthorizedException`.
- Verifies the token with `jwtService.verifyAsync(token, { secret: this.authService.getJwtSecret() })` (secret pulled from `JWT_SECRET` env var). Any verification failure (expired, bad signature, malformed) is caught and rethrown as a bare `UnauthorizedException` (401), never a more specific error.
- On success it stores the decoded payload on the request as `request.user = payload` — the only place `request.user` gets populated. This is also what `RoleGuard` reads directly (not `RequestContextService`) to make its role decision.
- It also pushes `payload.sub` (as `userId`), `payload.isOwner`, and `payload.roles` into the async request-context namespace (`getRequestNamespace()` from `src/modules/request-context/RequestContextService.ts`) when a context is active — each pushed individually and defensively type-checked, so a malformed/partial payload only skips the bad key rather than throwing.

**There are no refresh tokens.** `AuthModule`'s `JwtModule.registerAsync` sets a module-level default `signOptions: { expiresIn: '60s' }`, but `AuthService.signIn`'s explicit `signAsync(payload, { expiresIn: '1hr' })` call overrides that default per-call, so real access tokens are valid for 1 hour. There is no refresh-token endpoint, no token blacklist/revocation list, and no session storage.

**Password hashing**: `utils/hash.ts` uses `bcrypt` with `saltOrRounds = 10`. `hashPassword` is used by consumers (e.g. `UserService`) when creating/updating users — this module only verifies, via `isPassHashMatch`.

Key relationships:
- `src/modules/users` — `AuthModule` imports `UserModule` and injects the TypeORM `User` repository directly (`TypeOrmModule.forFeature([User])` in `auth.module.ts`) rather than going through `UserService`; `User` is global (no business column); its eager `roles` relation and its `isOwner` flag flow straight into the JWT payload.
- `src/modules/roles` — `Role` entity supplies the role `name` strings (`ROLE_ADMIN`/`ROLE_MANAGER`/`ROLE_STAFF` in `src/modules/roles/utils/constants.ts`) that end up in the JWT's `roles` claim and are later checked by `RoleGuard` (`src/modules/roles/guards/role.guard.ts`).
- No middleware resolves anything from the host: requests are handled the same whatever their subdomain, in production and in the HTTP test harness alike. `AppModule.configure` applies only `RequestIdMiddleware`.
- `utils/jwt-payload.ts` types both: `JwtPayload` (the signed claims, all optional because older tokens may lack a claim) and `AppRequest` (`Request & { user?: JwtPayload }`). Read `request.user` through `AppRequest` (e.g. `context.switchToHttp().getRequest<AppRequest>()`), never via untyped bracket access.
- `@PublicLogin()`/`@Public()` (`src/common/decorators/PublicLogin.ts`) is `SetMetadata(IS_PUBLIC_KEY, true)`, `IS_PUBLIC_KEY = 'isPublic'`; consumed exclusively by `AuthGuard`. It has no effect on `RoleGuard`.
- `@Roles(...roles)` (`src/common/decorators/PublicRole.ts`) is `SetMetadata(ROLES_KEY, roles)`, `ROLES_KEY = 'roles'`; consumed exclusively by `RoleGuard`, a separate module, not by anything in `auth/`.
- `src/app.module.ts` registers three global guards via repeated `APP_GUARD` provider entries, in this exact order: `AuthGuard`, then `RoleGuard`, then `ThrottlerGuard`. NestJS runs multiple `APP_GUARD` providers in registration order, so `AuthGuard` always populates `request.user` before `RoleGuard` reads it.

## Enforced Patterns

- **Password hashing is bcrypt, cost factor 10 — never store or compare plaintext.** Any new code that creates/updates a user's password must call `hashPassword` from `utils/hash.ts` before persisting, and any comparison must go through `isPassHashMatch`; this module deliberately does not export a "verify plaintext == plaintext" path.
- **Guards are global-only; you do not add `AuthGuard`/`RoleGuard` per-controller.** Because both are bound as `APP_GUARD` in `src/app.module.ts`, every controller in the app is protected by default. The only levers a controller author has are the metadata decorators: `@Public()` to skip **JWT verification only**, and `@Roles(ROLE_X, ...)` to require the JWT payload's flat `roles` contain at least one listed role name (or `isOwner`). If a route/class has no `@Roles(...)`, `RoleGuard.canActivate` returns `true` unconditionally — omitting it means "any authenticated user," not "no access."
- **`@Public()` and `@Roles()` must never both apply to the same route.** `RoleGuard.canActivate` destructures `user` off the request and returns `false` immediately if it's missing. If `AuthGuard` skipped verification because the route is `@Public()`, `request.user` is never set, so a route that's also `@Roles(...)`-guarded (whether directly or via class-level metadata) would be unconditionally denied rather than cleanly public. Because `Reflector.getAllAndOverride` walks handler-then-class, a `@Public()` method inside a controller carrying a class-level `@Roles(...)` (as `UserController` does with `@Roles(ROLE_ADMIN)`) would break unless that method also has no role requirement in effect. `AuthController.signIn` is safe today only because its controller has no class-level `@Roles(...)`.
- **Guard ordering is load-bearing.** `RoleGuard` depends on `AuthGuard` having already run and attached `request.user = payload`; this only works because `AuthGuard` is registered before `RoleGuard` in the `providers` array of `src/app.module.ts`. Reordering those `APP_GUARD` entries would make role checks read `undefined` on every non-public request.
- **Invalid/expired/malformed tokens all collapse to a bare 401.** `AuthGuard.canActivate` wraps `jwtService.verifyAsync` in a try/catch and rethrows every failure mode as a generic `UnauthorizedException()`. Do not rely on distinguishing "expired" vs "invalid" from the HTTP response — the client only ever sees 401 with no body detail.
- **There is no refresh-token flow or server-side revocation.** Tokens are valid for the full 1-hour lifetime set by the explicit `expiresIn: '1hr'` argument to `signAsync` in `AuthService.signIn` (this overrides the module-level `JwtModule.registerAsync` default of `60s` — don't assume that `60s` value is the real token lifetime). Changing a user's roles, `isOwner` flag, or password, or deleting the user, does not invalidate already-issued tokens — those changes only take effect on the user's next login.
- **Role names must match exactly** between what's stored on `Role.name` and what's passed to `@Roles(...)` — comparison in `RoleGuard` is a plain string `.includes()` against the token's `roles` array, so `@Roles('Admin')` would not match a token containing `roles: ['admin']`. Use the shared constants in `src/modules/roles/utils/constants.ts` rather than hardcoding role strings in new controllers.

## Gotchas

2026-09-21 — `AuthGuard` populates the request context only *after* JWT verification, so on the `@Public()` login route nothing (`userId`, `isOwner`, `roles`) is in context. That's why `AuthService` injects the `User` repository directly. Any login-time lookup must not go through a service that reads the caller from the request context .
