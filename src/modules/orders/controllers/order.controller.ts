import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Param,
    ParseIntPipe,
    Post,
    Put,
    Query,
} from '@nestjs/common';
import {
    ApiBadRequestResponse,
    ApiBearerAuth,
    ApiBody,
    ApiCreatedResponse,
    ApiExtraModels,
    ApiNoContentResponse,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiQuery,
    ApiTags,
    getSchemaPath,
} from '@nestjs/swagger';
import { Cache } from 'cache-manager';
import { invalidateFindAllCache } from '../../../infrastructure/cache/cache.util';
import { ControllerBase } from '../../../common/base/controller.base';
import { LocationScope } from '../../../common/decorators/LocationScope';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateOrderDto } from '../dto/order/create-order.dto';
import { OrderResponseDto } from '../dto/order/order-response.dto';
import { UpdateOrderDto } from '../dto/order/update-order.dto';
import { Order, OrderEntity } from '../entities/order.entity';
import { OrderSquareStatusService } from '../services/order-square-status.service';
import { OrderService } from '../services/order.service';
import { orderToResponseDto } from '../utils/entity-transformers/order.dto.transformer';
import { REVISION_ENTITY_TYPES } from '../../revision-history/constants/revision-entity-type';
import { RevisionHistoryDetailDto } from '../../revision-history/dto/revision-history-detail.dto';
import { RevisionHistoryListItemDto } from '../../revision-history/dto/revision-history-list-item.dto';
import { RevisionHistoryService } from '../../revision-history/revision-history.service';

@ApiTags('Order')
@ApiBearerAuth('access-token')
@Controller('orders')
@ApiExtraModels(Order, RevisionHistoryListItemDto, RevisionHistoryDetailDto)
export class OrderController extends ControllerBase<OrderEntity> {
    constructor(
        private readonly orderService: OrderService,
        private readonly revisionHistoryService: RevisionHistoryService,
        private readonly orderSquareStatusService: OrderSquareStatusService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            orderService,
            cacheManager,
            'OrderController',
            requestContextService,
            logger,
        );
    }

    /**
     * While majority of endpoints return the entity, this endpoint returns a response DTO. Due to the RecurringOrderSchedule entity DTO mapping not being direct to the object.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    @LocationScope('body', 'locationId')
    @ApiOperation({ summary: 'Creates a Order' })
    @ApiCreatedResponse({
        description: 'Order successfully created',
        type: OrderResponseDto,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: CreateOrderDto })
    async createOrderResponse(
        @Body() dto: CreateOrderDto,
    ): Promise<OrderResponseDto> {
        const result = await super.create(dto);
        return this.toResponse(result);
    }

    /**
     * While majority of endpoints return the entity, this endpoint returns a response DTO. Due to the RecurringOrderSchedule entity DTO mapping not being direct to the object.
     */
    @Put(':id')
    @ApiOperation({ summary: 'Updates a Order' })
    @ApiOkResponse({
        description: 'Order successfully updated',
        type: OrderResponseDto,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({ description: 'Order to update not found.' })
    @ApiBody({ type: UpdateOrderDto })
    async updateOrderResponse(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: UpdateOrderDto,
    ): Promise<OrderResponseDto> {
        const result = await super.update(id, dto);
        return this.toResponse(result);
    }

    @Get(':id/revisions')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Lists revision history for an order (metadata only, no payload)',
    })
    @ApiOkResponse({ type: [RevisionHistoryListItemDto] })
    async listOrderRevisions(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<RevisionHistoryListItemDto[]> {
        // Resolve the owning entity through the tenant/location-scoped service
        // first — RevisionHistoryService itself has no tenant/location
        // awareness, so this is what turns a cross-tenant/location id into
        // NotFoundException instead of a leak.
        await this.orderService.findOne(id);
        return this.revisionHistoryService.listRevisions(
            REVISION_ENTITY_TYPES.ORDER,
            id,
        );
    }

    @Get(':id/revisions/:revisionNumber')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Gets one revision including payload snapshot' })
    @ApiOkResponse({ type: RevisionHistoryDetailDto })
    async getOrderRevision(
        @Param('id', ParseIntPipe) id: number,
        @Param('revisionNumber', ParseIntPipe) revisionNumber: number,
    ): Promise<RevisionHistoryDetailDto> {
        // See listOrderRevisions — owning-entity lookup enforces tenant/location scope.
        await this.orderService.findOne(id);
        return this.revisionHistoryService.getRevisionOrThrow(
            REVISION_ENTITY_TYPES.ORDER,
            id,
            revisionNumber,
        );
    }

    @Put(':id/revisions/:revisionNumber/revert')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Reverts an order to a previous revision' })
    @ApiOkResponse({ type: OrderResponseDto })
    async revertOrder(
        @Param('id', ParseIntPipe) id: number,
        @Param('revisionNumber', ParseIntPipe) revisionNumber: number,
    ): Promise<OrderResponseDto> {
        const result = await this.orderService.revertToRevision(
            id,
            revisionNumber,
        );
        await invalidateFindAllCache('OrderService', this.cacheManager);
        return this.toResponse(result);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Order' })
    @ApiNoContentResponse({ description: 'Order successfully removed' })
    @ApiNotFoundResponse({ description: 'Order not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    /**
     * While majority of endpoints return the entity, this endpoint returns a response DTO. Due to the RecurringOrderSchedule entity DTO mapping not being direct to the object.
     */
    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Orders' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(OrderResponseDto) },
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
        name: 'search',
        required: false,
        type: String,
        description: 'search by recipient name or orderItems menuItem name',
    })
    @ApiQuery({
        name: 'filters',
        required: false,
        isArray: true,
        type: String,
        description: `Filterable fields. Use format: field=value. Available filters:\n
          - **orderCategory** (e.g., \`orderCategory=5\`) \n
          - **isFrozen** (e.g., \`isFrozen=true\`) \n
          - **status** (e.g., \`status=CANCELLED\`; defaults to \`status=ACTIVE\` when omitted) \n
          - **fulfillmentType** (e.g., \`fulfillmentType=pickup\`)`,
    })
    @ApiQuery({
        name: 'sortBy',
        required: false,
        type: String,
        description: `Field to sort by. Available options:\n
          - orderCategory name \n
          - recipient \n
          - fulfillmentDate \n
          - createdAt`,
    })
    @ApiQuery({
        name: 'sortOrder',
        required: false,
        enum: ['ASC', 'DESC'],
        description: 'Sort order: ASC or DESC',
    })
    @ApiQuery({
        name: 'startDate',
        required: false,
        type: String,
        description: 'Start date (inclusive) in ISO format (e.g., 2025-05-01)',
    })
    @ApiQuery({
        name: 'dateBy',
        required: false,
        type: String,
        description: '',
    })
    @ApiQuery({
        name: 'endDate',
        required: false,
        type: String,
        description: 'End date (inclusive) in ISO format (e.g., 2025-05-31)',
    })
    async findAllOrderResponses(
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
    ): Promise<PaginatedResult<OrderResponseDto>> {
        const result = await super.findAll(
            rawRelations,
            limit,
            cursor,
            sortBy,
            sortOrder,
            search,
            filters,
            dateBy,
            startDate,
            endDate,
        );
        return {
            items: await this.toResponses(result.items),
            nextCursor: result.nextCursor,
        };
    }

    /**
     * While majority of endpoints return the entity, this endpoint returns a response DTO. Due to the RecurringOrderSchedule entity DTO mapping not being direct to the object.
     */
    @Get(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves one Order' })
    @ApiOkResponse({ description: 'Order found', type: OrderResponseDto })
    @ApiNotFoundResponse({ description: 'Order not found' })
    async findOneOrderResponse(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<OrderResponseDto> {
        const result = await super.findOne(id);
        return this.toResponse(result);
    }

    private async toResponse(order: Order): Promise<OrderResponseDto> {
        return orderToResponseDto(
            order,
            await this.orderSquareStatusService.forOrder(order.id),
        );
    }

    private async toResponses(orders: Order[]): Promise<OrderResponseDto[]> {
        const square = await this.orderSquareStatusService.forOrders(
            orders.map((order) => order.id),
        );
        return orders.map((order) =>
            orderToResponseDto(order, square.get(order.id)),
        );
    }

    /**  ---------------------------- Unused Service Base Methods, but kept for reference ---------------------------- */

    /**
     * Not used, but kept for reference, this endpoint returns the entity, which doesn't satisfy clients.
     */
    async findOne(@Param('id', ParseIntPipe) id: number): Promise<Order> {
        return super.findOne(id);
    }

    /**
     * Not used, but kept for reference, this endpoint returns the entity, which doesn't satisfy clients.
     */
    @ApiQuery({
        name: 'businessId',
        required: false,
        type: Number,
        description:
            'Only rows of this business. Omit for every business. 400 if the entity has no business.',
    })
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
    ): Promise<PaginatedResult<Order>> {
        return super.findAll(
            rawRelations,
            limit,
            cursor,
            sortBy,
            sortOrder,
            search,
            filters,
            dateBy,
            startDate,
            endDate,
            businessId,
        );
    }

    // Not used, but kept for reference
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: UpdateOrderDto,
    ): Promise<Order> {
        return super.update(id, dto);
    }

    // Not used, but kept for reference,
    async create(@Body() dto: CreateOrderDto): Promise<Order> {
        return super.create(dto);
    }
}
