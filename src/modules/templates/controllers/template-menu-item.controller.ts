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
import { Roles } from '../../../common/decorators/PublicRole';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { invalidateFindAllCache } from '../../../infrastructure/cache/cache.util';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';
import { CreateTemplateMenuItemDto } from '../dto/template-menu-item/create-template-menu-item.dto';
import { UpdateTemplateMenuItemDto } from '../dto/template-menu-item/update-template-menu-item.dto';
import {
    TemplateMenuItem,
    TemplateMenuItemEntity,
} from '../entities/template-menu-item.entity';
import { TemplateMenuItemService } from '../services/template-menu-item.service';

@ApiTags('Template Menu Item')
@ApiBearerAuth('access-token')
@Roles(ROLE_STAFF, ROLE_MANAGER, ROLE_ADMIN)
@Controller('template-menu-items')
@ApiExtraModels(TemplateMenuItem)
export class TemplateMenuItemController extends ControllerBase<TemplateMenuItemEntity> {
    constructor(
        templateService: TemplateMenuItemService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            templateService,
            cacheManager,
            'TemplateMenuItemController',
            requestContextService,
            logger,
        );
    }

    /*@Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Template Menu Item' })
    @ApiCreatedResponse({
        description: 'Template Menu Item successfully created',
        type: TemplateMenuItem,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: CreateTemplateMenuItemDto })*/
    async create(
        @Body() _dto: CreateTemplateMenuItemDto,
    ): Promise<TemplateMenuItem> {
        throw new Error('Endpoint not available');
        /*const result = await super.create(dto);

        await invalidateFindAllCache('TemplateService', this.cacheManager);

        return result;*/
    }

    /*@Put(':id')
    @ApiOperation({ summary: 'Updates a Template Menu Item' })
    @ApiOkResponse({
        description: 'Template Menu Item successfully updated',
        type: TemplateMenuItem,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Template Menu Item to update not found.',
    })
    @ApiBody({ type: UpdateTemplateMenuItemDto })*/
    async update(
        @Param('id', ParseIntPipe) _id: number,
        @Body() _dto: UpdateTemplateMenuItemDto,
    ): Promise<TemplateMenuItem> {
        throw new Error('Endpoint not available');
        /*const result = await super.update(id, dto);

        await invalidateFindAllCache('TemplateService', this.cacheManager);

        return result;*/
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Template Menu Item' })
    @ApiNoContentResponse({
        description: 'Template Menu Item successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Template Menu Item not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        const result = await super.remove(id);

        await invalidateFindAllCache('TemplateService', this.cacheManager);

        return result;
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Template Menu Items' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(TemplateMenuItem) },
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
            - tablePosIndex`,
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
        description:
            'Search by menu item name (case-insensitive partial match)',
    })
    @ApiQuery({
        name: 'filters',
        required: false,
        isArray: true,
        type: String,
        description: `Filterable fields. Use format: field=value. Available filters:\n
          - **parentTemplate** (e.g., \`parentTemplate=5\`)`,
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
    ): Promise<PaginatedResult<TemplateMenuItem>> {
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
    @ApiOperation({ summary: 'Retrieves one Template Menu Item' })
    @ApiOkResponse({
        description: 'Template Menu Item found',
        type: TemplateMenuItem,
    })
    @ApiNotFoundResponse({ description: 'Template Menu Item not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<TemplateMenuItem> {
        return super.findOne(id);
    }
}
