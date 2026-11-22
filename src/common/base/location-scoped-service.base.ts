import { SelectQueryBuilder } from 'typeorm';
import { EntityBase } from './entity.base';
import { LocationScope } from './location-scope';
import { ServiceBase } from './service.base';

/**
 * Sits between `ServiceBase` and a domain's concrete service for
 * location-bound entities: orders and their line items, recurring schedules,
 * inventory areas, counts and area items, and user-location role assignments.
 * Their business comes from their location; they carry no business column.
 *
 * Deliberate exception to the "domain services only touch lifecycle hooks"
 * rule (see src/common/base/CLAUDE.md): this class overrides the concrete
 * `findOne`/`remove` methods so location authorization can't be forgotten by
 * an individual domain module.
 *
 * Scopes data, not requests:
 * - Reading/mutating an *existing* entity at a location the caller isn't
 *   assigned to behaves like the entity doesn't exist (`NotFoundException`)
 *   — never confirm another location's data exists.
 * - Authorizing a client-chosen target `locationId` on create is
 *   `RoleGuard`'s job, via `@LocationScope('body', 'locationId')` on the
 *   route — not this class. Moving an entity to another location is rejected
 *   by the domain validator (`IMMUTABLE_FIELD`).
 * - A location the guard can't see (derived from a referenced entity, e.g.
 *   `InventoryAreaCount` via `inventoryAreaId`) is checked in
 *   `createEntity` with `assertLocationAuthorized`.
 *
 * The owner (`isOwner` request-context value) bypasses every location check.
 *
 * A domain service extending this only needs to: add a `locationId` column to
 * its entity, stamp it from `dto.locationId` inside `createEntity`, and change
 * `extends ServiceBase<X>` to `extends LocationScopedServiceBase<X>` — no
 * constructor changes required.
 */
export abstract class LocationScopedServiceBase<
    TEntity extends EntityBase<any, any, any>,
> extends ServiceBase<TEntity> {
    // Lazily built: this class adds no constructor, so subclasses keep
    // calling `super(repo, prefix, requestContext, validator?)` unchanged.
    private _locationScope?: LocationScope;
    private get locationScope(): LocationScope {
        return (this._locationScope ??= new LocationScope(
            this.requestContextService,
        ));
    }

    protected isOwner(): boolean {
        return this.locationScope.isOwner();
    }

    protected getAuthorizedLocationIds(): number[] {
        return this.locationScope.getAuthorizedLocationIds();
    }

    /**
     * The owner is authorized for every location
     * without a per-location `UserLocation` assignment row.
     */
    protected isLocationAuthorized(locationId: number): boolean {
        return this.locationScope.isLocationAuthorized(locationId);
    }

    protected assertLocationAuthorized(locationId: number): void {
        this.locationScope.assertLocationAuthorized(locationId);
    }

    async findOne(
        id: number,
        relations?: string[],
    ): Promise<TEntity['__Entity']> {
        return this.locationScope.assertVisible(
            await super.findOne(id, relations),
        );
    }

    async remove(id: number): Promise<boolean> {
        // `ServiceBase.remove` looks the row up through the raw manager,
        // bypassing `findOne`; route through `findOne` first so a row at an
        // unassigned location 404s instead of being deleted.
        await this.findOne(id);
        return super.remove(id);
    }

    protected applyScope(
        query: SelectQueryBuilder<TEntity['__Entity']>,
        options?: { locationId?: number; businessId?: number },
    ): void {
        super.applyScope(query, options);
        this.locationScope.applyToQuery(query, options);
    }

    /**
     * Results vary by which locations the caller is authorized for (an
     * unscoped `findAll` implicitly filters to the caller's location set — see
     * `applyScope` above), so the cache key folds that in.
     */
    public getCacheScope(): string {
        return this.locationScope.cacheScope(super.getCacheScope());
    }

    /**
     * Unlike `getCacheScope()`, invalidation deliberately drops the location
     * component: a create/update/remove at one location must invalidate the
     * `findAll` cache for every location-view variant, not just the writer's
     * own. Falls back to the base (location-free) scope.
     */
    public getCacheInvalidationScope(): string {
        return super.getCacheScope();
    }
}
