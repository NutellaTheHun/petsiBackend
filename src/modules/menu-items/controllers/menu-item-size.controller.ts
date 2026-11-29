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
import { MenuItemSizeDto } from '../dto/menu-item-size/menu-item-size.dto';
import {
    MenuItemSize,
    MenuItemSizeEntity,
} from '../entities/menu-item-size.entity';
import { MenuItemSizeService } from '../services/menu-item-size.service';

@ApiTags('Menu Item Size')
@ApiBearerAuth('access-token')
@Controller('menu-item-sizes')
@ApiExtraModels(MenuItemSize)
export class MenuItemSizeController extends ControllerBase<MenuItemSizeEntity> {
    constructor(
        sizeService: MenuItemSizeService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            sizeService,
            cacheManager,
            'MenuItemSizeController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Menu Item Size' })
    @ApiCreatedResponse({
        description: 'Menu Item Size successfully created',
        type: MenuItemSize,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: MenuItemSizeDto })
    async create(@Body() dto: MenuItemSizeDto): Promise<MenuItemSize> {
        return super.create(dto);
    }

    @Put(':id')
    @ApiOperation({ summary: 'Updates a Menu Item Size' })
    @ApiOkResponse({
        description: 'Menu Item Size successfully updated',
        type: MenuItemSize,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({ description: 'Menu Item Size to update not found.' })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: MenuItemSizeDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: MenuItemSizeDto,
    ): Promise<MenuItemSize> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Menu Item Size' })
    @ApiNoContentResponse({
        description: 'Menu Item Size successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Menu Item Size not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Menu Item Sizes' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(MenuItemSize) },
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
            - name`,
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
    ): Promise<PaginatedResult<MenuItemSize>> {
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
    @ApiOperation({ summary: 'Retrieves one Menu Item Size' })
    @ApiOkResponse({ description: 'Menu Item Size found', type: MenuItemSize })
    @ApiNotFoundResponse({ description: 'Menu Item Size not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<MenuItemSize> {
        return super.findOne(id);
    }
}
