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
    InventoryAreaItem,
    InventoryAreaItemEntity,
} from '../entities/inventory-area-item.entity';
import { InventoryAreaItemService } from '../services/inventory-area-item.service';

@ApiTags('Inventory Area Item')
@ApiBearerAuth('access-token')
@Controller('inventory-area-items')
@ApiExtraModels(InventoryAreaItem)
/**
 * Read-only: count items are written only through their count's
 * `countedInventoryItems` array, so there are no create, update or delete
 * routes.
 */
export class InventoryAreaItemController extends ReadControllerBase<InventoryAreaItemEntity> {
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

    /** Count items change whenever their count is written, so reads aren't cached. */
    protected cachesReads(): boolean {
        return false;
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
          - **inventoryAreaCount** (e.g., \`inventoryAreaCount=5\`)`,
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
