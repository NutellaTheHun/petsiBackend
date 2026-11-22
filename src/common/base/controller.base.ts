import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
    Body,
    Delete,
    HttpCode,
    HttpStatus,
    Inject,
    NotFoundException,
    Param,
    ParseIntPipe,
    Post,
    Put,
} from '@nestjs/common';
import { Cache } from 'cache-manager';
import { stringify } from 'flatted';
import { PinoLogger } from 'nestjs-pino';
import { invalidateFindAllCache } from '../../infrastructure/cache/cache.util';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { EntityBase } from './entity.base';
import { ReadControllerBase } from './read-controller.base';
import { ServiceBase } from './service.base';

/**
 * The full REST surface: the list and get-by-id routes from
 * `ReadControllerBase` plus `POST`, `PUT :id` and `DELETE :id`, wrapping a
 * `ServiceBase`. Writes refresh the `findOne` entry and invalidate the
 * `findAll` entries for the service prefix.
 */
export class ControllerBase<
    TEntity extends EntityBase<any, any, any>,
> extends ReadControllerBase<TEntity> {
    constructor(
        protected readonly entityService: ServiceBase<TEntity>,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        controllerPrefix: string,
        requestContextService: RequestContextService,
        logger: PinoLogger,
    ) {
        super(
            entityService,
            cacheManager,
            controllerPrefix,
            requestContextService,
            logger,
        );
    }

    @Post()
    async create(@Body() createDto: any): Promise<TEntity['__Entity']> {
        const result = await this.entityService.create(createDto);

        // Invalidate findAll cache
        await invalidateFindAllCache(
            this.entityService.servicePrefix,
            this.cacheManager,
            this.entityService.getCacheInvalidationScope(),
        );
        return result;
    }

    @Put(':id')
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() updateDto: any,
    ): Promise<TEntity['__Entity']> {
        // Update
        const updated = await this.entityService.update(id, updateDto);

        if (this.cachesReads()) {
            const cacheKey = this.findOneCacheKey(id);

            // Cache result
            await this.cacheManager.set(cacheKey, stringify(updated), 60_000);
            this.logCacheEvent('RESULT CACHED', 'UPDATE', cacheKey);
        }

        // Invalidate findAll cache
        await invalidateFindAllCache(
            this.entityService.servicePrefix,
            this.cacheManager,
            this.entityService.getCacheInvalidationScope(),
        );
        return updated;
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        // Remove from db
        const removal = await this.entityService.remove(id);
        if (removal) {
            // invalidate findOne and findAll cache
            const singleCacheKey = this.findOneCacheKey(id);
            await this.cacheManager.del(singleCacheKey);
            this.logCacheEvent('CACHE INVALIDATED', 'REMOVE', singleCacheKey);
            await invalidateFindAllCache(
                this.entityService.servicePrefix,
                this.cacheManager,
                this.entityService.getCacheInvalidationScope(),
            );
        } else {
            throw new NotFoundException();
        }
    }
}
