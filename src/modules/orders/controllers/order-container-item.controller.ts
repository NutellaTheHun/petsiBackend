import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
    Body,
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
import { ControllerBase } from '../../../common/base/controller.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateOrderContainerItemDto } from '../dto/order-container-item/create-order-container-item.dto';
import { UpdateOrderContainerItemDto } from '../dto/order-container-item/update-order-container-item.dto';
import {
    OrderContainerItem,
    OrderContainerItemEntity,
} from '../entities/order-container-item.entity';
import { OrderContainerItemService } from '../services/order-container-item.service';

@ApiTags('Order Container Item')
@ApiBearerAuth('access-token')
@Controller('order-container-items')
@ApiExtraModels(OrderContainerItem)
export class OrderContainerItemController extends ControllerBase<OrderContainerItemEntity> {
    constructor(
        service: OrderContainerItemService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            service,
            cacheManager,
            'OrderContainerItemController',
            requestContextService,
            logger,
        );
    }

    /*@Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Order Menu Item Component' })
    @ApiCreatedResponse({
        description: 'Order Menu Item Component successfully created',
        type: OrderContainerItem,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: CreateOrderContainerItemDto })*/
    async create(
        @Body() _dto: CreateOrderContainerItemDto,
    ): Promise<OrderContainerItem> {
        throw new Error('Endpoint not available');
        /*const result = await super.create(dto);
    
        await invalidateFindAllCache('OrderMenuItemService', this.cacheManager);
    
        return super.create(dto);*/
    }

    /*@Put(':id')
    @ApiOperation({ summary: 'Updates a Order Menu Item Component' })
    @ApiOkResponse({
        description: 'Order Menu Item Component successfully updated',
        type: OrderContainerItem,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Order Menu Item Component to update not found.',
    })
    @ApiBody({ type: UpdateOrderContainerItemDto })*/
    async update(
        @Param('id', ParseIntPipe) _id: number,
        @Body() _dto: UpdateOrderContainerItemDto,
    ): Promise<OrderContainerItem> {
        throw new Error('Endpoint not available');
        /*const result = await super.update(id, dto);

        await invalidateFindAllCache('OrderMenuItemService', this.cacheManager);

        return super.update(id, dto);*/
    }

    /* Container lines are managed via parent Order update. */
    /*
    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Order Menu Item Component' })
    @ApiNoContentResponse({
        description: 'Order Menu Item Component successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Order Menu Item Component not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        const result = await super.remove(id);

        await invalidateFindAllCache('OrderMenuItemService', this.cacheManager);

        return result;
    }
    */

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Retrieves an array of Order Menu Item Component',
    })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(OrderContainerItem) },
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
                - containedItem name`,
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
          - **parentOrderMenuItem** (e.g., \`parentOrderMenuItem=5\`)`,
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
        // ControllerBase.findAll; Nest passes them undefined.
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
    ): Promise<PaginatedResult<OrderContainerItem>> {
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
    @ApiOperation({ summary: 'Retrieves one Order Menu Item Component' })
    @ApiOkResponse({
        description: 'Order Menu Item Component found',
        type: OrderContainerItem,
    })
    @ApiNotFoundResponse({ description: 'Order Menu Item Component not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<OrderContainerItem> {
        return super.findOne(id);
    }
}
