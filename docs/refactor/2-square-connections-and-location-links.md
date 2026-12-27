# Refactor brief 2: Square connections and location links

> **Superseded by the single-business refactor** (`prd/single-business-single-site/prd.md`). The app now runs one business at one store, with no `Business` or `Location` entity, no owner and a single Square connection. Kept as history only.


Grill me on this plan. Stress-test the data model, the order-conversion rule and the edge cases before I build it.

## Background

- NestJS + TypeORM + PostgreSQL bakery app. One-way Square → Petsi integration (orders, catalog, locations) using the `square` SDK v46+. Module: `src/modules/square` (see its `CLAUDE.md` and the `square` skill).
- Multi-tenancy is being removed and replaced by a small `Business` entity (brief 1): `Business` 1—* `Location`, and catalog rows carry a nullable `businessId` (null = shared).
- The owner runs **two businesses with two separate Square accounts**: Petsi Pies and a Cake Shop.
- Not in production; no migrations.

## Current state

- `SquareConnection`: **one per tenant**, holds encrypted OAuth tokens, `merchantId`, `status` (`connected` / `needs_reauth` / …), default order category, `catalogSyncedAt`. A merchant can belong to only one tenant.
- Every Square table is keyed by `tenantId`, which in practice already means "which Square account":
  - `SquareLocationLink` unique `(tenantId, squareLocationId)`; `SquareCategoryLink` `(tenantId, squareCategoryId)`; `SquareItemHint` `(tenantId, squareItemId)`; `SquareSizeAlias` `(tenantId, squareVariationName)`; `SquareVariationLink` `(tenantId, squareVariationId)`; `SquareModifierLink` `(tenantId, squareModifierId)`; `SquareOrderLink` `(tenantId, squareOrderId)`; `SquareOrderIssue` `(tenantId, squareOrderId)`; `SquareUnresolvedLine` `(tenantId, squareOrderId, squareLineUid)`.
- About 30 `*ForCurrentTenant` service methods read `tenantId` from the request context.
- Webhooks are routed by `merchant_id` → connection. The OAuth state JWT carries `tenantId` + `userId` (`SquareOAuthStateService.issue(tenantId, userId, ttl)`). The token refresh cron already iterates every `connected` connection.
- Access: `@RequiresFeature(SQUARE_INTEGRATION)` on Square controllers. `TenantAdminGuard` covers connect/disconnect and location links; `@Roles(ADMIN, MANAGER)` covers catalog mapping across the whole tenant.
- Order ingest writes through `requestContext.runWithContext({ tenantId, isTenantAdmin: true, userId, locations: undefined, roles: undefined }, …)`.
- **Location links:** `SquareLocationLink.locationId` is a nullable FK to a Petsi `Location` and **not unique**. Several Square locations can already map to one Petsi location. Sync writes `squareName`, `squareStatus`, `timezone`; `enabled` and `locationId` are user choices.
- **The mapper copies the fulfillment type as-is** (`utils/square-order-mapper.ts`, `mapFulfillmentFields`): Square PICKUP → Petsi `pickup`, DELIVERY → `delivery` with the recipient's address. `fulfillmentType` and `deliveryAddress` are Square-owned order fields (`SQUARE_OWNED_ORDER_FIELDS`).

## The Chill on Park case

- On Petsi's Square account there is a location, **"Chill on Park"**. Online customers place **pickup** orders there.
- In reality Chill on Park is a **completely separate business** that buys from Petsi and lets Petsi customers pick up there. It **does not use the app** and is **not** a Petsi location.
- Those orders are baked at the **main bakery** and must show up there as **delivery** orders to Chill on Park.
- **No lead time:** the delivery is due at the customer's pickup time.

## Proposed design

```
Business (Petsi Pies, Cake Shop)
 └── SquareConnection   0..1 per business; unique merchantId
       └── SquareLocationLink   one per Square location
             ├── locationId ──▶ Petsi location that makes the order (must be in the connection's business)
             ├── pickupHandling: 'as_is' | 'deliver_to_spot'
             ├── squareAddress            (synced from Square, like squareName)
             └── deliveryAddressOverride  (optional)
```

| Square location | → Petsi location | Pickup rule | Destination |
|---|---|---|---|
| Petsi Main | Main Bakery | as-is | n/a |
| Chill on Park | Main Bakery | deliver to this spot | Chill on Park's address |
| Cake Shop | Cake Shop | as-is | n/a |

**Connections**
- `SquareConnection` gets `businessId` (unique). The OAuth callback finds the row by `merchantId` and updates it, or creates a new one. Reconnecting the same account refreshes tokens; connecting a different merchant to a business that already has one: reject or replace? (open question)
- **Keep OAuth** with one Square application that both sellers authorize. Don't switch to personal access tokens: you'd need one developer app per account and lose refresh and the revoke webhook. One webhook subscription receives both merchants' events, and the signature check and `merchant_id` routing already handle that.
- The OAuth state carries `businessId` + `userId` instead of `tenantId`.
- Disconnecting one account never touches the other: `markDisconnected(connectionId)`.

**Link tables**
- Replace `tenantId` with `connectionId` (FK to `SquareConnection`) on every Square table; uniques become `(connectionId, squareXId)`. Size aliases are per account: the cake shop's "6 inch" and the pie shop's "Large" don't collide.
- One Petsi menu item may be mapped from both catalogs if both shops sell it. But mapping is only allowed to menu items **visible to the connection's business** (shared or same business).
- `defaultOrderCategoryId` stays per connection (cake orders → "Cakes").

**Order conversion with `deliver_to_spot`**
- Square **PICKUP** → Petsi `delivery`. `deliveryAddress` = `deliveryAddressOverride ?? squareAddress`; the recipient stays the customer (name/phone/email from Square); `fulfillmentDate` = Square pickup time (no lead time).
- A Square **DELIVERY** placed at that location stays a normal delivery to the customer's address.
- The pure mapper takes the link's rule as an input, so it stays unit-testable.
- `SquareOrderLink` records **which Square location link** the order came through, so the order response can show "via Chill on Park". Otherwise staff see an anonymous delivery.
- Changing a link's rule only affects orders on their next ingest or re-sync; already-imported orders aren't rewritten.

**Routes** (the `*ForCurrentTenant` methods take `connectionId` from the route and 404 if it doesn't exist):
```
GET    /square/connections                      list accounts (business, merchant name, status)
POST   /square/connections/authorize            body/query: businessId
DELETE /square/connections/:id
PATCH  /square/connections/:id/default-category
GET    /square/connections/:id/catalog          + mapping writes under it
GET    /square/connections/:id/location-links   + map / enable / resync / pickupHandling
/square/locations/:locationId/order-issues …    unchanged (already location-scoped)
```

**Access**
- Connect/disconnect and location links: owner only (`OwnerGuard`, renamed from `TenantAdminGuard`).
- Catalog mapping: owner, or an admin/manager at any location in the connection's business. The cake shop manager can map the cake catalog, not the pie shop's.
- Drop `@RequiresFeature(SQUARE_INTEGRATION)`; "a connection exists" replaces it.
- Ingest's `runWithContext` drops `tenantId` and uses the owner flag.

## Open questions to grill on

- Should `businessId` live on the connection (proposed), or should the link be the only connection to a business?
- A second, different merchant authorizes for a business that already has a connection: reject, or replace (and what happens to the old link rows)?
- Should a Petsi location only receive links from one connection? (Proposed: yes, via "the location's business = the connection's business".)
- `deliver_to_spot` with **no address** (Square has none and there's no override): block enabling the link, or record an order issue at ingest?
- Is a two-value `pickupHandling` enough, or are there other plausible rules (e.g. force pickup at the Petsi location)?
- How should the frontend show "via Chill on Park"? A response field from `OrderSquareStatusService`, or a stored column on `Order`?
- Square-owned field checks: with conversion, `fulfillmentType` stored on the order no longer equals Square's. Does the staff-edit rejection in `OrderValidator` still compare correctly (it compares against the stored value, so probably yes)? Is a staff edit of `deliveryAddress` on a converted order allowed?
- Catalog mapping targets restricted by business visibility: what happens to existing variation links if a menu item changes business?
- Should unresolved lines and order issues show per connection, per location, or both? (The "attention" summary: aggregate across connections, or per connection?)
- Test impact: specs currently delete Square rows by `tenantId` before the tenant. What's the new cleanup order (by `connectionId`)?

## Related briefs

- Depends on brief 1 (`Business`, `OwnerGuard`, removal of tenancy).
