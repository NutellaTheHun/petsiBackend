---
module: src/modules/businesses
last_reviewed: 2026-11-15
---

## Overview

One entity, `Business`: a shop the owner runs (Petsi Pies, the Cake Shop). It has an `id`, a globally unique `name`, and `createdAt`/`updatedAt`. Nothing else lives on it; settings and Square links point at it from their own tables. A business groups locations (`Location.businessId`, set on create and never changed; see `src/modules/locations/CLAUDE.md`) and partitions catalog data.

`BusinessService` extends the plain `ServiceBase` (no tenant or location scoping). `BusinessValidator` has one rule: the name is unique (`ALREADY_EXISTS` on `name`). `BusinessChangeDetector` diffs `name` only, so a rename to the same name is a no-op.

Routes (`/businesses`): `GET` and `GET :id` for any authenticated user (no `@Roles`). `POST` and `PUT :id` for the owner only, through `@UseGuards(OwnerGuard)`.

## Enforced Patterns

- **A business is never deleted.** No delete route exists. `BusinessController` overrides `remove` without a route decorator, which hides the `DELETE :id` that `ControllerBase` would otherwise contribute (Nest reads route metadata from the most-derived method). `DELETE /businesses/:id` is a 404, as asserted in `business.http.spec.ts`. Don't add `@Delete` back.
- **Every foreign key to `Business` is non-null with `onDelete: 'RESTRICT'`.** The one exception is `Setting.businessId`, which is nullable (null = the global default) but still restricts. Combined with no delete route, this means a business that owns data can't disappear, and a spec that forgets cleanup fails loudly when it deletes its business.
- **Specs seed a business with `seedBusiness(repo, P, suffix?)`** (`utils/business-test.util.ts`). It's a plain function, not an injectable, so any testing module that registers the `Business` entity can use it without importing `BusinessesModule`. Create the business first in `beforeAll` and delete it last in `afterAll`. Pass a distinct `suffix` to get a second business in the same file. The `business` table is shared by every spec, so `findAll` assertions need a large `limit`. For a fixed-name business reused across runs (the seed, shared fixture locations in test utils) use the idempotent `ensureBusiness(repo, name)` instead; never in an atomic spec. A test util that doesn't inject the `Business` repository can reach it with `locationRepo.manager.getRepository(Business)`.

## Gotchas
