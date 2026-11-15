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
import { ControllerBase } from '../../../common/base/controller.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateInventoryItemPackageDto } from '../dto/inventory-item-package/create-inventory-item-package.dto';
import { UpdateInventoryItemPackageDto } from '../dto/inventory-item-package/update-inventory-item-package.dto';
import {
    InventoryItemPackage,
    InventoryItemPackageEntity,
} from '../entities/inventory-item-package.entity';
import { InventoryItemPackageService } from '../services/inventory-item-package.service';

@ApiTags('Inventory Item Package')
@ApiBearerAuth('access-token')
@Controller('inventory-item-packages')
@ApiExtraModels(InventoryItemPackage)
export class InventoryItemPackageController extends ControllerBase<InventoryItemPackageEntity> {
    constructor(
        packageService: InventoryItemPackageService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            packageService,
            cacheManager,
            'InventoryItemPackageController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Inventory Item Package' })
    @ApiCreatedResponse({
        description: 'Inventory Item Package successfully created',
        type: InventoryItemPackage,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: CreateInventoryItemPackageDto })
    async create(
        @Body() dto: CreateInventoryItemPackageDto,
    ): Promise<InventoryItemPackage> {
        return super.create(dto);
    }

    @Put(':id')
    @ApiOperation({ summary: 'Updates a Inventory Item Package' })
    @ApiOkResponse({
        description: 'Inventory Item Package successfully updated',
        type: InventoryItemPackage,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Inventory Item Package to update not found.',
    })
    @ApiBody({ type: UpdateInventoryItemPackageDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: UpdateInventoryItemPackageDto,
    ): Promise<InventoryItemPackage> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Inventory Item Package' })
    @ApiNoContentResponse({
        description: 'Inventory Item Package successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Inventory Item Package not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Inventory Item Packages' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(InventoryItemPackage) },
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
            - packageName`,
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
    ): Promise<PaginatedResult<InventoryItemPackage>> {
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
    @ApiOperation({ summary: 'Retrieves one Inventory Item Package' })
    @ApiOkResponse({
        description: 'Inventory Item Package found',
        type: InventoryItemPackage,
    })
    @ApiNotFoundResponse({ description: 'Inventory Item Package not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<InventoryItemPackage> {
        return super.findOne(id);
    }
}
