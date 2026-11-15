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
    Query,
} from '@nestjs/common';
import {
    ApiBearerAuth,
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
import { ControllerBase } from '../../../common/base/controller.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { invalidateFindAllCache } from '../../../infrastructure/cache/cache.util';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryAreaItemDto } from '../dto/inventory-area-item/create-inventory-area-item.dto';
import { UpdateInventoryAreaItemDto } from '../dto/inventory-area-item/update-inventory-area-item.dto';
import {
    InventoryAreaItem,
    InventoryAreaItemEntity,
} from '../entities/inventory-area-item.entity';
import { InventoryAreaItemService } from '../services/inventory-area-item.service';

@ApiTags('Inventory Area Item')
@ApiBearerAuth('access-token')
@Controller('inventory-area-items')
@ApiExtraModels(InventoryAreaItem)
export class InventoryAreaItemController extends ControllerBase<InventoryAreaItemEntity> {
    constructor(
        itemCountService: InventoryAreaItemService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            itemCountService,
            cacheManager,
            'InventoryAreaItemController',
            requestContextService,
            logger,
        );
    }

    /*@Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Inventory Area Item' })
    @ApiCreatedResponse({
        description: 'Inventory Area Item successfully created',
        type: InventoryAreaItem,
    })
    @ApiBadRequestResponse({
        description: 'Bad request: ValidationException or DatabaseException',
    })
    @ApiBody({ type: CreateInventoryAreaItemDto })*/
    async create(
        @Body() _dto: CreateInventoryAreaItemDto,
    ): Promise<InventoryAreaItem> {
        throw new Error('Endpoint not available');
        /*const result = await super.create(dto);

        await invalidateFindAllCache(
            'InventoryAreaCountService',
            this.cacheManager,
        );

        return result;*/
    }

    /*@Put(':id')
    @ApiOperation({ summary: 'Updates a Inventory Area Item' })
    @ApiOkResponse({
        description: 'Inventory Area Item successfully updated',
        type: InventoryAreaItem,
    })
    @ApiBadRequestResponse({
        description: 'Bad request: ValidationException or DatabaseException',
    })
    @ApiNotFoundResponse({
        description: 'Inventory Area Item to update not found.',
    })
    @ApiBody({ type: UpdateInventoryAreaItemDto })*/
    async update(
        @Param('id', ParseIntPipe) _id: number,
        @Body() _dto: UpdateInventoryAreaItemDto,
    ): Promise<InventoryAreaItem> {
        throw new Error('Endpoint not available');
        /*const result = await super.update(id, dto);

        await invalidateFindAllCache(
            'InventoryAreaCountService',
            this.cacheManager,
        );

        return result;*/
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Inventory Area Item' })
    @ApiNoContentResponse({
        description: 'Inventory Area Item successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Inventory Area Item not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        const result = await super.remove(id);

        await invalidateFindAllCache(
            'InventoryAreaCountService',
            this.cacheManager,
        );

        return result;
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Inventory Area Items' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(InventoryAreaItem) },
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
      - countedItem \n
      - amount`,
    })
    @ApiQuery({
        name: 'sortOrder',
        required: false,
        enum: ['ASC', 'DESC'],
        description: 'Sort order: ASC or DESC',
    })
    @ApiQuery({
        name: 'search',
        required: false,
        type: String,
        description: 'search by InventoryItem name',
    })
    @ApiQuery({
        name: 'filters',
        required: false,
        isArray: true,
        type: String,
        description: `Filterable fields. Use format: field=value. Available filters:\n
          - **parentInventoryCount** (e.g., \`parentInventoryCount=5\`)`,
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
    ): Promise<PaginatedResult<InventoryAreaItem>> {
        return super.findAll(
            rawRelations,
            limit,
            cursor,
            sortBy,
            sortOrder,
            search,
            filters,
            undefined,
            undefined,
            undefined,
            businessId,
        );
    }

    @Get(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves one Inventory Area Item' })
    @ApiOkResponse({
        description: 'Inventory Area Item found',
        type: InventoryAreaItem,
    })
    @ApiNotFoundResponse({ description: 'Inventory Area Item not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<InventoryAreaItem> {
        return super.findOne(id);
    }
}
