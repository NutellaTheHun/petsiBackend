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
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { EntityBase } from './entity.base';
import { ReadControllerBase } from './read-controller.base';
import { ServiceBase } from './service.base';

/**
 * The full REST surface: the list and get-by-id routes from
 * `ReadControllerBase` plus `POST`, `PUT :id` and `DELETE :id`, wrapping a
 * `ServiceBase`. The write routes only delegate: the service invalidates
 * the cached reads after commit.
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
        return this.entityService.create(createDto);
    }

    @Put(':id')
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() updateDto: any,
    ): Promise<TEntity['__Entity']> {
        return this.entityService.update(id, updateDto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        if (!(await this.entityService.remove(id))) {
            throw new NotFoundException();
        }
    }
}
