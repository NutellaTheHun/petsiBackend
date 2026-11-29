import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Get, Inject, Param, ParseIntPipe, Query } from '@nestjs/common';
import { Cache } from 'cache-manager';
import { parse, stringify } from 'flatted';
import { PinoLogger } from 'nestjs-pino';
import {
    trackFindAllKey,
    trackFindOneKey,
} from '../../infrastructure/cache/cache.util';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { EntityBase } from './entity.base';
import { ReadServiceBase } from './read-service.base';

/**
 * The read-only REST surface: `GET` (list) and `GET :id`, wrapping a
 * `ReadServiceBase`. `ControllerBase` extends it with the write routes.
 *
 * Reads are cached for 60 s by default. A subclass whose rows change
 * through another service (a child written only through its parent) opts
 * out by overriding `cachesReads()` to return `false`; its reads then go
 * straight to the service and nothing is stored or tracked.
 *
 * Controllers never invalidate. Every cached key is tracked (`findAll` keys
 * per service and invalidation scope, `findOne` keys per entity id), and
 * `ServiceBase`'s write path drops them after commit, so a write from any
 * caller (a route, Square ingest, a cron) leaves no stale entry.
 *
 * Reads go through the service's cache (`entityService.cacheManager`, the
 * service's own module's `CACHE_MANAGER`), never the controller's, so the
 * keys a controller stores are the ones its service drops even when the
 * controller is declared in another module (testing modules do this).
 */
export class ReadControllerBase<TEntity extends EntityBase<any, any, any>> {
    constructor(
        protected readonly entityService: ReadServiceBase<TEntity>,
        // Unused: reads use the service's cache (see above). Kept so the
        // subclass constructors don't all change in this step.
        @Inject(CACHE_MANAGER) _cacheManager: Cache,
        public controllerPrefix: string,
        private readonly requestContextService: RequestContextService,
        private readonly logger: PinoLogger,
    ) {}

    protected get cacheManager(): Cache {
        return this.entityService.cacheManager;
    }

    /** Override to return `false` to disable caching of `findAll`/`findOne`. */
    protected cachesReads(): boolean {
        return true;
    }

    protected logCacheEvent(
        event: 'CACHE HIT' | 'RESULT CACHED',
        action: string,
        cacheKey: string,
    ): void {
        this.logger.debug(
            {
                controllerPrefix: this.controllerPrefix,
                servicePrefix: this.entityService.servicePrefix,
                action,
                cacheKey,
            },
            event,
        );
    }

    protected findOneCacheKey(id: number): string {
        return `${this.entityService.servicePrefix}-findOne-${this.entityService.getCacheScope()}-${id}`;
    }

    @Get()
    async findAll(
        @Query('relations') rawRelations?: string | string[],
        @Query('limit') limit?: number,
        @Query('offset') cursor?: string,
        @Query('sortBy') sortBy?: string,
        @Query('sortOrder') sortOrder?: 'ASC' | 'DESC',
        @Query('search') search?: string,
        @Query('filters') filters?: string[],
        @Query('dateBy') dateBy?: string,
        @Query('startDate') startDate?: string, // ISO format string
        @Query('endDate') endDate?: string, // ISO format string
        @Query('businessId', new ParseIntPipe({ optional: true }))
        businessId?: number,
    ): Promise<{ items: TEntity['__Entity'][]; nextCursor?: string }> {
        const relations = normalizeRelations(rawRelations);

        const filterArray = Array.isArray(filters)
            ? filters
            : filters
              ? [filters]
              : [];

        const options = {
            relations,
            limit,
            cursor,
            sortBy,
            sortOrder,
            search,
            filters: filterArray,
            dateBy,
            startDate,
            endDate,
            businessId,
        };

        if (!this.cachesReads()) {
            return this.entityService.findAll(options);
        }

        // Build cache key — for location-scoped entities, scoped by the
        // caller's authorized locations so a cached response for one set of
        // locations can never be served to another.
        // The business filter is part of the serialized options, so a list
        // for one business is never served for another.
        const cacheScope = this.entityService.getCacheScope();
        const cacheKey = `${this.entityService.servicePrefix}-findAll-${cacheScope}-${JSON.stringify(
            options,
        )}`;

        // Check cache
        const cached = await this.cacheManager.get<string>(cacheKey);
        if (cached) {
            this.logCacheEvent('CACHE HIT', 'FIND_ALL', cacheKey);
            return parse(cached) as {
                items: TEntity['__Entity'][];
                nextCursor?: string;
            };
        }

        // Query DB
        const result = await this.entityService.findAll(options);

        // Add key for invalidation
        await trackFindAllKey(
            this.entityService.servicePrefix,
            cacheKey,
            this.cacheManager,
            60_000,
            this.entityService.getCacheInvalidationScope(),
        );

        // Cache Result
        if (result) {
            this.logCacheEvent('RESULT CACHED', 'FIND_ALL', cacheKey);
            await this.cacheManager.set(cacheKey, stringify(result), 60_000);
        }
        return result;
    }

    @Get(':id')
    async findOne(
        @Param('id', ParseIntPipe) id: number,
        @Query('relations') rawRelations?: string | string[],
    ): Promise<TEntity['__Entity']> {
        const relations = normalizeRelations(rawRelations);

        if (!this.cachesReads()) {
            return this.entityService.findOne(id, relations);
        }

        // Build cache key — for location-scoped entities, scoped by the
        // caller's authorized locations; see findAll above.
        const cacheKey = this.findOneCacheKey(id);

        // Check cache
        const cached = await this.cacheManager.get<string>(cacheKey);
        if (cached) {
            this.logCacheEvent('CACHE HIT', 'FIND_ONE', cacheKey);

            // return if cache hit
            return parse(cached) as TEntity['__Entity'];
        }

        // Query DB
        const result = await this.entityService.findOne(id, relations);

        // Add key for invalidation, then cache result
        await trackFindOneKey(
            this.entityService.servicePrefix,
            id,
            cacheKey,
            this.cacheManager,
            60_000,
        );
        await this.cacheManager.set(cacheKey, stringify(result), 60_000);
        this.logCacheEvent('RESULT CACHED', 'FIND_ONE', cacheKey);
        return result;
    }
}

function normalizeRelations(rawRelations?: string | string[]): string[] {
    if (!rawRelations) {
        return [];
    }
    const relations = Array.isArray(rawRelations)
        ? rawRelations
        : [rawRelations];
    return relations.filter((r) => r !== undefined && r !== 'undefined');
}
