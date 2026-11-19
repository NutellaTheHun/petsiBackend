import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SelectQueryBuilder } from 'typeorm';
import { EntityBase } from './entity.base';
import { ServiceBase } from './service.base';

/**
 * Sits between `ServiceBase` and a domain's concrete service for
 * location-bound entities: orders and their line items, recurring schedules,
 * inventory areas, counts and area items, and user-location role assignments.
 * Their business comes from their location; they carry no business or tenant
 * column.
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
    protected isOwner(): boolean {
        return this.requestContextService.get<boolean>('isOwner') === true;
    }

    protected getAuthorizedLocationIds(): number[] {
        const locations =
            this.requestContextService.get<
                { locationId: number; roles: string[] }[]
            >('locations') ?? [];
        return locations.map((l) => l.locationId);
    }

    /**
     * The owner is authorized for every location
     * without a per-location `UserLocation` assignment row.
     */
    protected isLocationAuthorized(locationId: number): boolean {
        return (
            this.isOwner() ||
            this.getAuthorizedLocationIds().includes(locationId)
        );
    }

    protected assertLocationAuthorized(locationId: number): void {
        if (!this.isLocationAuthorized(locationId)) {
            throw new ForbiddenException();
        }
    }

    async findOne(
        id: number,
        relations?: string[],
    ): Promise<TEntity['__Entity']> {
        const entity = await super.findOne(id, relations);
        if (
            !this.isLocationAuthorized(
                (entity as { locationId: number }).locationId,
            )
        ) {
            throw new NotFoundException();
        }
        return entity;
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

        if (options?.locationId != null) {
            this.assertLocationAuthorized(options.locationId);
            query.andWhere('entity.locationId = :locationId', {
                locationId: options.locationId,
            });
            return;
        }

        if (!this.isOwner()) {
            const locationIds = this.getAuthorizedLocationIds();
            if (locationIds.length === 0) {
                query.andWhere('1 = 0');
            } else {
                query.andWhere('entity.locationId IN (:...locationIds)', {
                    locationIds,
                });
            }
        }
    }

    /**
     * Results vary by which locations the caller is authorized for (an
     * unscoped `findAll` implicitly filters to the caller's location set — see
     * `applyScope` above), so the cache key folds that in, or two callers with
     * different location assignments could be served each other's cached
     * results.
     */
    public getCacheScope(): string {
        const baseScope = super.getCacheScope();
        if (this.isOwner()) {
            return `${baseScope}|owner`;
        }
        const locationIds = [...this.getAuthorizedLocationIds()].sort(
            (a, b) => a - b,
        );
        return `${baseScope}|locations:${locationIds.join(',')}`;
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
