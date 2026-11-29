import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { HttpStatus, Inject, NotFoundException } from '@nestjs/common';
import { Cache } from 'cache-manager';
import {
    FindOptionsWhere,
    In,
    QueryBuilder,
    Repository,
    SelectQueryBuilder,
} from 'typeorm';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { PaginatedResult } from '../dto/paginated-result';
import { AppHttpException } from '../exceptions/app-http-exception';
import { DatabaseError } from '../exceptions/database-error';
import { EntityBase } from './entity.base';

export interface FindAllOptions {
    relations?: string[];
    limit?: number;
    cursor?: string;
    sortBy?: string;
    sortOrder?: 'ASC' | 'DESC';
    search?: string;
    filters?: string[];
    dateBy?: string;
    startDate?: string;
    endDate?: string;
    locationId?: number;
    businessId?: number;
}

/**
 * The read half of every service: `findOne`, `findAll` (filters, search,
 * sort, date range, cursor pagination, business filter, scope hook) and the
 * cache-scope hooks `ControllerBase`/`ReadControllerBase` use. No create,
 * update or remove.
 *
 * `ServiceBase` extends this with the write path. A child entity that is
 * written only through its parent extends this directly (or
 * `LocationScopedReadServiceBase` when it's location-bound).
 */
export abstract class ReadServiceBase<
    TEntity extends EntityBase<any, any, any>,
> {
    /**
     * The cache of the module that provides this service
     * (`CacheModule.register()` is per module). Its controller caches reads
     * here and `ServiceBase`'s write path invalidates them here.
     * Property-injected so subclasses keep their constructor signature.
     */
    @Inject(CACHE_MANAGER)
    public readonly cacheManager: Cache;

    constructor(
        protected readonly entityRepo: Repository<TEntity['__Entity']>,
        public readonly servicePrefix: string,
        protected readonly requestContextService: RequestContextService,
    ) {}

    async findAll(
        options?: FindAllOptions,
    ): Promise<PaginatedResult<TEntity['__Entity']>> {
        // Set options with default settings
        options = {
            limit: 10,
            sortOrder: 'ASC',
            ...options,
        };

        // Start query with query builder
        const query = this.entityRepo.createQueryBuilder('entity');

        // Unconditional (unlike applyFilters/applySearch/applyDate below, which only
        // run when the caller supplied the relevant option): location scoping
        // must never depend on the caller passing anything. See
        // LocationScopedServiceBase. The optional business filter
        // (options.businessId) is applied here too.
        this.applyScope(query, options);

        if (options.relations && options.relations.length > 0) {
            const relations = this.buildRelationStatements(options.relations);
            for (const relation of relations) {
                query.leftJoinAndSelect(relation.property, relation.alias);
            }
        }

        if (options.limit) {
            query.limit(options.limit + 1);
        }

        if (options.cursor) {
            const operator = options?.sortOrder === 'DESC' ? '<' : '>';
            query.andWhere(
                `entity.${options.sortBy ?? 'id'} ${operator} :cursor`,
                {
                    cursor: options.cursor,
                },
            );
        }

        if (options.sortBy && options.sortOrder) {
            this.applySortBy(query, options.sortBy, options.sortOrder);
        }

        if (options.search?.trim()) {
            this.applySearch(query, options.search.trim().toLowerCase());
        }

        if (options.filters) {
            // options.filters is always an array of strings here
            // e.g. ['inventoryArea=1', 'inventoryArea=2']
            const filterMap: Record<string, string[]> = {};
            for (const filter of options.filters) {
                const [key, value] = filter.split('=');
                if (!key || value === undefined) continue;
                if (!filterMap[key]) filterMap[key] = [];
                filterMap[key].push(value);
            }
            this.applyFilters(query, filterMap);
        }

        if (options.startDate) {
            this.applyDate(
                query,
                options.startDate,
                options.endDate,
                options.dateBy,
            );
        }

        // run query
        let results: TEntity['__Entity'][] = [];
        try {
            results = await query.getMany();
        } catch (err) {
            throw DatabaseError.fromTypeOrmError(err);
        }

        // handle cursor
        let nextCursor: string | undefined;
        if (options.limit) {
            // doesnt handle if sortByValue has duplicates
            if (results.length > options.limit) {
                const nextEntity = results.pop()!;
                const cursorCol = options.sortBy ?? 'id';
                nextCursor = String(
                    (nextEntity as Record<string, unknown>)[cursorCol],
                );
            }
        }

        // return result and cursor
        return {
            items: results,
            nextCursor,
        };
    }

    /**
     * @returns Entity or throws NotFoundException
     */
    async findOne(
        id: number,
        relations?: string[],
    ): Promise<TEntity['__Entity']> {
        // run query and return
        let result: TEntity['__Entity'] | null;
        try {
            result = await this.entityRepo.findOne({
                where: { id } as unknown as FindOptionsWhere<TEntity>,
                relations: relations,
            });
        } catch (err) {
            throw DatabaseError.fromTypeOrmError(err);
        }

        if (!result) {
            throw new NotFoundException();
        }

        return result;
    }

    async findEntitiesById(
        ids: number[],
        relations?: Array<keyof TEntity['__Entity']>,
    ): Promise<TEntity['__Entity'][]> {
        // run query and return
        const result = await this.entityRepo.find({
            where: { id: In(ids) } as unknown as FindOptionsWhere<TEntity>,
            relations: relations as string[],
        });

        return result;
    }

    getQueryBuilder(): QueryBuilder<TEntity['__Entity']> {
        try {
            return this.entityRepo.createQueryBuilder();
        } catch (err) {
            throw DatabaseError.fromTypeOrmError(err);
        }
    }

    protected applySearch(
        _query: SelectQueryBuilder<TEntity['__Entity']>,
        _search: string,
    ): void {
        // Default: do nothing. To be overridden by subclass if needed.
    }

    protected applyFilters(
        _query: SelectQueryBuilder<TEntity['__Entity']>,
        _filters: Record<string, string[]>,
    ): void {
        // Default: do nothing. To be overridden by subclass if needed.
    }

    protected applyDate(
        _query: SelectQueryBuilder<TEntity['__Entity']>,
        _startDate: string,
        _endDate?: string,
        _dateBy?: string,
    ) {
        // Default: do nothing. To be overridden by subclass if needed.
    }

    protected applySortBy(
        _query: SelectQueryBuilder<TEntity['__Entity']>,
        _sortBy: string,
        _sortOrder: 'ASC' | 'DESC',
    ): void {
        // To be overridden by subclass if needed.

        // Default:
        _query.orderBy('entity.id', 'ASC');
    }

    /**
     * Always runs on `findAll`, regardless of what the caller passed in
     * `options` — a domain subclass overriding `applyFilters` for its own
     * filters never affects this, since it's a distinct hook. Overrides
     * (`LocationScopedServiceBase` / `LocationScopedReadServiceBase`, which
     * add the caller's location scoping) must call `super.applyScope`.
     *
     * The base applies the optional business filter: with
     * `options.businessId`, only rows whose `businessId` column equals it.
     * An entity without a `businessId` column rejects the filter with a 400
     * `INVALID_REQUEST` rather than silently ignoring it. Omitted means every
     * business, for every caller (it's a visibility filter, not a boundary).
     */
    protected applyScope(
        query: SelectQueryBuilder<TEntity['__Entity']>,
        options?: { locationId?: number; businessId?: number },
    ): void {
        if (options?.businessId == null) {
            return;
        }
        if (
            !this.entityRepo.metadata.findColumnWithPropertyName('businessId')
        ) {
            throw new AppHttpException(
                `${this.entityRepo.metadata.name} has no business to filter by`,
                HttpStatus.BAD_REQUEST,
                'INVALID_REQUEST',
                { fields: ['businessId'] },
            );
        }
        query.andWhere('entity.businessId = :businessId', {
            businessId: options.businessId,
        });
    }

    /**
     * Default: no scoping (a constant, so every caller shares one cache entry
     * per set of `findAll` options; the business filter is one of those
     * options and so already part of the key). Overridden by the
     * location-scoped bases so that the controller's cache keys fold in the
     * caller's authorized locations, which affect its query results —
     * otherwise a cached response for one caller's locations could be served
     * to a caller with different locations within the cache TTL. Public (unlike
     * `applyScope`) because the controller — a sibling class, not a
     * subclass — needs to call it when building cache keys.
     */
    public getCacheScope(): string {
        return '';
    }

    /**
     * The scope the controller uses when tracking/invalidating `findAll`
     * cache entries on create/update/remove. Defaults to `getCacheScope()`.
     * The location-scoped bases override this to drop the location
     * component so a single write invalidates every location-view variant of
     * the `findAll` cache, not just the writer's own location scope.
     */
    public getCacheInvalidationScope(): string {
        return this.getCacheScope();
    }

    buildRelationStatements(
        relations: string[],
    ): { property: string; alias: string }[] {
        const result: { property: string; alias: string }[] = [];
        for (const relation of relations) {
            const string = relation.split('.');
            if (string.length === 1) {
                result.push({
                    property: `entity.${string[0]}`,
                    alias: string[0],
                });
            } else {
                const rel = string.at(-1)!;
                const alias = string.at(-2)!;
                result.push({ property: `${alias}.${rel}`, alias: rel });
            }
        }
        return result;
    }
}
