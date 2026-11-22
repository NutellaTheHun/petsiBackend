import { Repository, SelectQueryBuilder } from 'typeorm';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { EntityBase } from './entity.base';
import { LocationScope } from './location-scope';
import { ReadServiceBase } from './read-service.base';

/**
 * The read-only form of `LocationScopedServiceBase`, for location-bound
 * children written only through their parent. Same rules (shared through
 * `LocationScope`): `findOne` 404s for a row at a location the caller isn't
 * assigned to, `findAll` is filtered to the caller's locations (or an
 * explicitly passed, authorized `locationId`), the owner bypasses every
 * check, and the cache scope folds in the caller's locations.
 */
export abstract class LocationScopedReadServiceBase<
    TEntity extends EntityBase<any, any, any>,
> extends ReadServiceBase<TEntity> {
    private readonly locationScope: LocationScope;

    constructor(
        entityRepo: Repository<TEntity['__Entity']>,
        servicePrefix: string,
        requestContextService: RequestContextService,
    ) {
        super(entityRepo, servicePrefix, requestContextService);
        this.locationScope = new LocationScope(requestContextService);
    }

    protected isOwner(): boolean {
        return this.locationScope.isOwner();
    }

    protected getAuthorizedLocationIds(): number[] {
        return this.locationScope.getAuthorizedLocationIds();
    }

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

    protected applyScope(
        query: SelectQueryBuilder<TEntity['__Entity']>,
        options?: { locationId?: number; businessId?: number },
    ): void {
        super.applyScope(query, options);
        this.locationScope.applyToQuery(query, options);
    }

    public getCacheScope(): string {
        return this.locationScope.cacheScope(super.getCacheScope());
    }

    public getCacheInvalidationScope(): string {
        return super.getCacheScope();
    }
}
