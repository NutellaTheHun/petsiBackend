---
module: src/modules/locations
last_reviewed: 2026-11-30
---

## Overview

One entity: `Location` (a physical site belonging to exactly one `Business`, permanently). `UserLocation`, the `/user-locations` endpoints and `@LocationScope` are gone: users hold a flat role set (`User.roles`, `src/modules/users`).

`Location` is global: `LocationService` extends plain `ServiceBase`, so `findAll` lists every business's locations (narrow it with the optional `businessId` filter) and `findOne`/`remove` work on any id. The cache scope is the base's constant.

`Location.business` is a non-null `ManyToOne` with `onDelete: 'RESTRICT'`, exposed as the scalar `businessId` column: a business that still has locations can't be deleted. One `LocationDto` serves `POST` and `PUT`: every field required (`address`/`phoneNumber`/`email` nullable via `@RequiredNullable()`), plus `version` on `PUT`. `businessId` is required on both. On create an unknown one is `REFERENCE_NOT_FOUND`; on update `LocationValidator` compares it to `ctx.stored` (echo passes, change is `IMMUTABLE_FIELD`). Build requests with `locationToDto`. `POST /locations` is owner-only (`@UseGuards(OwnerGuard)` on top of the controller's `@Roles(ROLE_ADMIN)`); update, delete and reads stay `@Roles(ROLE_ADMIN)`.


## Enforced Patterns

- **`LocationValidator` only checks `businessId`** (see Overview). There is no uniqueness validation.
- **Seeding locations in specs.** Use the shared `seedLocation(repo, P, business, suffix?)` (`utils/location-test.util.ts`) for one location in a given business, or `LocationTestUtil.seedLocations(P, count?, business?)`, which seeds a `${P}-location-business` when none is passed and returns it as `business`. Neither registers cleanup. Clean up with `deleteLocations(P, locations)`: it deletes those locations and any other `P`-prefixed location in their businesses (e.g. one a test created through `LocationService`), then any business `seedLocations` created that is left empty; a business you passed in is yours to delete afterwards (the business FK restricts, so locations go first). Deleting a location cascades its operational rows, but nothing cascades a location away any more. Any direct `locationRepo.save` must set `businessId`. Shared fixture locations that test utils reuse across runs by fixed name get their business from `ensureBusiness(repo, name)` (`businesses/utils/business-test.util.ts`). Locations are global, so an unfiltered `findAll()` in a spec may not reach a freshly seeded row on its first page: filter by `businessId`.

## Gotchas
