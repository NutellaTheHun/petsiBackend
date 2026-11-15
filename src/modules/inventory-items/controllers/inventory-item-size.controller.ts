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
import { CreateInventoryItemSizeDto } from '../dto/inventory-item-size/create-inventory-item-size.dto';
import { UpdateInventoryItemSizeDto } from '../dto/inventory-item-size/update-inventory-item-size.dto';
import {
    InventoryItemSize,
    InventoryItemSizeEntity,
} from '../entities/inventory-item-size.entity';
import { InventoryItemSizeService } from '../services/inventory-item-size.service';

@ApiTags('Inventory Item Size')
@ApiBearerAuth('access-token')
@Controller('inventory-item-sizes')
@ApiExtraModels(InventoryItemSize)
export class InventoryItemSizeController extends ControllerBase<InventoryItemSizeEntity> {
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

    /*@Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Inventory Item Size' })
    @ApiCreatedResponse({
        description: 'Inventory Item Size successfully created',
        type: InventoryItemSize,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: CreateInventoryItemSizeDto })*/
    async create(
        @Body() _dto: CreateInventoryItemSizeDto,
    ): Promise<InventoryItemSize> {
        throw new Error('Endpoint not available');
        /*const result = await super.create(dto);

        await invalidateFindAllCache('InventoryItemService', this.cacheManager);
        await invalidateFindAllCache('InventoryAreaItemService', this.cacheManager);

        return result;*/
    }

    /*@Put(':id')
    @ApiOperation({ summary: 'Updates a Inventory Item Size' })
    @ApiOkResponse({
        description: 'Inventory Item Size successfully updated',
        type: InventoryItemSize,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Inventory Item Size to update not found.',
    })
    @ApiBody({ type: UpdateMenuItemSizeDto })*/
    async update(
        @Param('id', ParseIntPipe) _id: number,
        @Body() _dto: UpdateInventoryItemSizeDto,
    ): Promise<InventoryItemSize> {
        throw new Error('Endpoint not available');
        /*const result = await super.update(id, dto);

        await invalidateFindAllCache('InventoryItemService', this.cacheManager);
        await invalidateFindAllCache('InventoryAreaItemService', this.cacheManager);

        return result;*/
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Inventory Item Size' })
    @ApiNoContentResponse({
        description: 'Inventory Item Size successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Inventory Item Size not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        const result = await super.remove(id);

        await invalidateFindAllCache('InventoryItemService', this.cacheManager);
        await invalidateFindAllCache(
            'InventoryAreaItemService',
            this.cacheManager,
        );

        return result;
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
