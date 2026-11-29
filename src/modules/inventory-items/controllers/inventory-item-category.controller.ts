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
    ApiConflictResponse,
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
import { ControllerBase } from '../../../common/base/controller.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryItemCategoryDto } from '../dto/inventory-item-category/inventory-item-category.dto';
import {
    InventoryItemCategory,
    InventoryItemCategoryEntity,
} from '../entities/inventory-item-category.entity';
import { InventoryItemCategoryService } from '../services/inventory-item-category.service';

@ApiTags('Inventory Item Category')
@ApiBearerAuth('access-token')
@Controller('inventory-item-categories')
@ApiExtraModels(InventoryItemCategory)
export class InventoryItemCategoryController extends ControllerBase<InventoryItemCategoryEntity> {
    constructor(
        categoryService: InventoryItemCategoryService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            categoryService,
            cacheManager,
            'InventoryItemCategoryController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Inventory Item Category' })
    @ApiCreatedResponse({
        description: 'Inventory Item Category successfully created',
        type: InventoryItemCategory,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: InventoryItemCategoryDto })
    async create(
        @Body() dto: InventoryItemCategoryDto,
    ): Promise<InventoryItemCategory> {
        return super.create(dto);
    }

    @Put(':id')
    @ApiOperation({ summary: 'Updates a Inventory Item Category' })
    @ApiOkResponse({
        description: 'Inventory Item Category successfully updated',
        type: InventoryItemCategory,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Inventory Item Category to update not found.',
    })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: InventoryItemCategoryDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: InventoryItemCategoryDto,
    ): Promise<InventoryItemCategory> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Inventory Item Category' })
    @ApiNoContentResponse({
        description: 'Inventory Item Category successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Inventory Item Category not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Retrieves an array of Inventory Item Categories',
    })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(InventoryItemCategory) },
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
              - categoryName`,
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
    ): Promise<PaginatedResult<InventoryItemCategory>> {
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
    @ApiOperation({ summary: 'Retrieves one Inventory Item Category' })
    @ApiOkResponse({
        description: 'Inventory Item Category found',
        type: InventoryItemCategory,
    })
    @ApiNotFoundResponse({ description: 'Inventory Item Category not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<InventoryItemCategory> {
        return super.findOne(id);
    }
}
