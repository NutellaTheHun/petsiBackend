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
    InventoryItemSize,
    InventoryItemSizeEntity,
} from '../entities/inventory-item-size.entity';
import { InventoryItemSizeService } from '../services/inventory-item-size.service';

@ApiTags('Inventory Item Size')
@ApiBearerAuth('access-token')
@Controller('inventory-item-sizes')
@ApiExtraModels(InventoryItemSize)
/**
 * Read-only: sizes are written only through their inventory item's `sizes`
 * array, so there are no create, update or delete routes.
 */
export class InventoryItemSizeController extends ReadControllerBase<InventoryItemSizeEntity> {
    constructor(
        sizeService: InventoryItemSizeService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            sizeService,
            cacheManager,
            'InventoryItemSizeController',
            requestContextService,
            logger,
        );
    }

    /** Sizes change whenever their item is written, so reads aren't cached. */
    protected cachesReads(): boolean {
        return false;
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Inventory Item Sizes' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(InventoryItemSize) },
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
            - cost`,
    })
    @ApiQuery({
        name: 'sortOrder',
        required: false,
        enum: ['ASC', 'DESC'],
        description: 'Sort order: ASC or DESC',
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
        _search?: string,
        _filters?: string[],
        _dateBy?: string,
        _startDate?: string,
        _endDate?: string,
        @Query('businessId', new ParseIntPipe({ optional: true }))
        businessId?: number,
    ): Promise<PaginatedResult<InventoryItemSize>> {
        return super.findAll(
            rawRelations,
            limit,
            cursor,
            sortBy,
            sortOrder,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            businessId,
        );
    }

    @Get(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves one Inventory Item Size' })
    @ApiOkResponse({
        description: 'Inventory Item Size found',
        type: InventoryItemSize,
    })
    @ApiNotFoundResponse({ description: 'Inventory Item Size not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<InventoryItemSize> {
        return super.findOne(id);
    }
}
