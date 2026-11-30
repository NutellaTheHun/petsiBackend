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
import { LocationScope } from '../../../common/decorators/LocationScope';
import { InventoryAreaCountDto } from '../dto/inventory-area-count/inventory-area-count.dto';
import {
    InventoryAreaCount,
    InventoryAreaCountEntity,
} from '../entities/inventory-area-count.entity';
import { InventoryAreaCountService } from '../services/inventory-area-count.service';

@ApiTags('Inventory Area Count')
@ApiBearerAuth('access-token')
@Controller('inventory-area-counts')
@ApiExtraModels(InventoryAreaCount)
export class InventoryAreaCountController extends ControllerBase<InventoryAreaCountEntity> {
    constructor(
        areaCountService: InventoryAreaCountService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            areaCountService,
            cacheManager,
            'InventoryAreaCountController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @LocationScope('body', 'locationId')
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates an Inventory Area Count' })
    @ApiCreatedResponse({
        description: 'Inventory Area Count successfully created',
        type: InventoryAreaCount,
    })
    @ApiBadRequestResponse({
        description: 'Bad request: ValidationException or DatabaseException',
    })
    @ApiBody({ type: InventoryAreaCountDto })
    async create(
        @Body() dto: InventoryAreaCountDto,
    ): Promise<InventoryAreaCount> {
        return super.create(dto);
    }

    @Put(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Updates a Inventory Area Count' })
    @ApiOkResponse({
        description: 'Inventory Area Count successfully updated',
        type: InventoryAreaCount,
    })
    @ApiBadRequestResponse({
        description: 'Bad request: ValidationException or DatabaseException',
    })
    @ApiNotFoundResponse({
        description: 'Inventory Area Count to update not found.',
    })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: InventoryAreaCountDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: InventoryAreaCountDto,
    ): Promise<InventoryAreaCount> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Inventory Area Count' })
    @ApiNoContentResponse({
        description: 'Inventory Area Count successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Inventory Area Count not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Inventory Area Count' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(InventoryAreaCount) },
                },
                nextCursor: {
                    type: 'string',
                    example: '2',
                },
            },
        },
    })
    @ApiQuery({
        name: 'filters',
        required: false,
        isArray: true,
        type: String,
        description: `Filterable fields. Use format: filters=field,value. Available filters:\n
      - **inventoryArea** (e.g., \`filters=inventoryArea,5\`)`,
    })
    @ApiQuery({
        name: 'sortBy',
        required: false,
        type: String,
        description: `Field to sort by. Available options:\n
            - countDate\n
            - inventoryArea (by name)`,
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
        name: 'endDate',
        required: false,
        type: String,
        description: 'End date (inclusive) in ISO format (e.g., 2025-05-31)',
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
        description: 'search by InventoryItem name',
    })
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
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('businessId', new ParseIntPipe({ optional: true }))
        businessId?: number,
    ): Promise<PaginatedResult<InventoryAreaCount>> {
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

    @Get(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves one Inventory Area Count' })
    @ApiOkResponse({
        description: 'Inventory Area Count found',
        type: InventoryAreaCount,
    })
    @ApiNotFoundResponse({ description: 'Inventory Area Count not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<InventoryAreaCount> {
        return super.findOne(id);
    }
}
