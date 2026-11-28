import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Param,
    ParseIntPipe,
    Query,
} from '@nestjs/common';
import {
    ApiBearerAuth,
    ApiExtraModels,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiQuery,
    ApiTags,
    getSchemaPath,
} from '@nestjs/swagger';
import { Cache } from 'cache-manager';
import { ReadControllerBase } from '../../../common/base/read-controller.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    OrderMenuItem,
    OrderMenuItemEntity,
} from '../entities/order-menu-item.entity';
import { OrderMenuItemService } from '../services/order-menu-item.service';

@ApiTags('Order Menu Item')
@ApiBearerAuth('access-token')
@Controller('order-menu-items')
@ApiExtraModels(OrderMenuItem)
/**
 * Read-only: order items are written only through their order's `orderedItems`
 * array, so there are no create, update or delete routes.
 */
export class OrderMenuItemController extends ReadControllerBase<OrderMenuItemEntity> {
    constructor(
        orderItemService: OrderMenuItemService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            orderItemService,
            cacheManager,
            'OrderMenuItemController',
            requestContextService,
            logger,
        );
    }

    /** Order items change whenever their order is written, so reads aren't cached. */
    protected cachesReads(): boolean {
        return false;
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Order Menu Items' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(OrderMenuItem) },
                },
                nextCursor: {
                    type: 'string',
                    example: '2',
                },
            },
        },
    })
    @ApiQuery({
        name: 'relations',
        required: false,
        isArray: true,
        type: String,
    })
    @ApiQuery({ name: 'limit', required: false, type: Number })
    @ApiQuery({ name: 'offset', required: false, type: String })
    @ApiQuery({
        name: 'sortBy',
        required: false,
        type: String,
        description: `Field to sort by. Available options:\n
            - menuItem name '\n
            - quantity`,
    })
    @ApiQuery({
        name: 'sortOrder',
        required: false,
        enum: ['ASC', 'DESC'],
        description: 'Sort order: ASC or DESC',
    })
    @ApiQuery({
        name: 'filters',
        required: false,
        isArray: true,
        type: String,
        description: `Filterable fields. Use format: field=value. Available filters:\n
          - **parentOrder** (e.g., \`parentOrder=5\`)`,
    })
    @ApiQuery({
        name: 'businessId',
        required: false,
        type: Number,
        description:
            'Only rows of this business. Omit for every business. 400 if the entity has no business.',
    })
    async findAll(
        // Undecorated `_` params are positional placeholders for
        // ReadControllerBase.findAll; Nest passes them undefined.
        @Query('relations') rawRelations?: string | string[],
        @Query('limit') limit?: number,
        @Query('offset') cursor?: string,
        @Query('sortBy') sortBy?: string,
        @Query('sortOrder') sortOrder?: 'ASC' | 'DESC',
        @Query('search') search?: string,
        @Query('filters') filters?: string[],
        _dateBy?: string,
        _startDate?: string,
        _endDate?: string,
        @Query('businessId', new ParseIntPipe({ optional: true }))
        businessId?: number,
    ): Promise<PaginatedResult<OrderMenuItem>> {
        return super.findAll(
            rawRelations,
            limit,
            cursor,
            sortBy,
            sortOrder,
            undefined,
            filters,
            undefined,
            undefined,
            undefined,
            businessId,
        );
    }

    @Get(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves one Order Menu Item' })
    @ApiOkResponse({
        description: 'Order Menu Item found',
        type: OrderMenuItem,
    })
    @ApiNotFoundResponse({ description: 'Order Menu Item not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<OrderMenuItem> {
        return super.findOne(id);
    }
}
