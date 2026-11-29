---
module: src/modules/locations
last_reviewed: 2026-11-16
---

## Overview

Two entities: `Location` (a physical site belonging to exactly one `Business`, permanently) and `UserLocation` (assigns a `User` to a `Location` with a set of `Role`s held specifically at that location — a user's roles at one location are independent of their roles at another). The owner (`User.isOwner`) has access to every location without needing a `UserLocation` row.

`Location` is global: `LocationService` extends plain `ServiceBase`, so `findAll` lists every business's locations (narrow it with the optional `businessId` filter) and `findOne`/`remove` work on any id. The cache scope is the base's constant.

`Location.business` is a non-null `ManyToOne` with `onDelete: 'RESTRICT'`, exposed as the scalar `businessId` column: a business that still has locations can't be deleted. `businessId` is required on `CreateLocationDto` and absent from `UpdateLocationDto`, so over HTTP a `PUT` that sends it is a 400 `INVALID_REQUEST` from the pipe (`forbidNonWhitelisted`). `LocationValidator` covers service-level callers: on create a missing `businessId` is `MISSING_PROPERTY` and an unknown one `REFERENCE_NOT_FOUND`; on update a different `businessId` is `IMMUTABLE_FIELD` (resolved with `'businessId' in dto`, then `enforceUnchanged` against the stored value). `POST /locations` is owner-only (`@UseGuards(OwnerGuard)` on top of the controller's `@Roles(ROLE_ADMIN)`); update, delete and reads stay `@Roles(ROLE_ADMIN)`.

`UserLocation` is operational data: `UserLocationService` extends `LocationScopedServiceBase` directly. It has no business column; `locationId` is a scalar column (not a relation) so scoping never needs a join. Users and roles are global, so one user can hold assignments (with the same role rows) at locations in both businesses, and one login carries all of them in the token's `locations` claim.

## Enforced Patterns

- **Location authorization is split by layer** (`src/common/base/location-scoped-service.base.ts`, used by `UserLocationService`): acting on an *existing* entity at a location the caller isn't assigned to behaves like the entity doesn't exist (`NotFoundException` from the service — never confirm the row exists). Targeting a `locationId` the caller chose on create is a 403 from `RoleGuard` via `@LocationScope('body', 'locationId')` on the route — the service no longer checks it. Moving an existing row to another location is rejected by the validator with `IMMUTABLE_FIELD`. Do not swap the 404 and 403 cases when extending this.
- **`UserLocationService.createEntity` only copies `locationId` from the DTO**; the base class does the scoping — no constructor changes, no manual scoping calls in domain code. Do not override `create`/`update`/`findAll`/`findOne`/`remove` in the domain service itself; scoping lives in the base class.
- **Cache scope must fold in location authorization.** `LocationScopedServiceBase.getCacheScope()` is `|owner` or `|locations:<sorted ids>`, because two callers with different location assignments must not be served each other's cached `findAll` results. `getCacheInvalidationScope()` deliberately drops the location component so a write at one location invalidates the `findAll` cache for every location-view variant.
- **Never trust a client-supplied `locationId` for scoping decisions.** The create route's `@LocationScope` makes `RoleGuard` check the body's `locationId` against the caller's JWT `locations` claim before the service runs.
- **`UserLocationService` loads `roles` for every update** (`getUpdateDiffRelations()` is `['roles']`), and `updateEntity` replaces them from `roleIds` when present.
- **`UserLocationValidator` validates identity, not business rules** — it calls `enforceExists` against `userRepo`/`roleRepo` for every id present in the resolved identity (looping over `roleIds` individually), and nothing else. `LocationValidator` only checks `businessId` (see Overview). There is no uniqueness validation for either entity.
- **Seeding locations in specs.** Use the shared `seedLocation(repo, P, business, suffix?)` (`utils/location-test.util.ts`) for one location in a given business, or `LocationTestUtil.seedLocations(P, count?, business?)`, which seeds a `${P}-location-business` when none is passed and returns it as `business`. Neither registers cleanup. Clean up with `deleteLocations(P, locations)`: it deletes those locations and any other `P`-prefixed location in their businesses (e.g. one a test created through `LocationService`), then any business `seedLocations` created that is left empty; a business you passed in is yours to delete afterwards (the business FK restricts, so locations go first). Deleting a location cascades its operational rows, but nothing cascades a location away any more. Any direct `locationRepo.save` must set `businessId`. Shared fixture locations that test utils reuse across runs by fixed name get their business from `ensureBusiness(repo, name)` (`businesses/utils/business-test.util.ts`). Locations are global, so an unfiltered `findAll()` in a spec may not reach a freshly seeded row on its first page: filter by `businessId`.

## Gotchas
