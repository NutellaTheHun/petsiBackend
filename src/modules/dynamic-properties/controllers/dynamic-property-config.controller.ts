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
    Put,
    Post,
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
import { Roles } from '../../../common/decorators/PublicRole';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { ROLE_ADMIN, ROLE_MANAGER } from '../../roles/utils/constants';
import { DynamicPropertyConfigDto } from '../dto/dynamic-property-config/dynamic-property-config.dto';
import {
    DynamicPropertyConfig,
    DynamicPropertyConfigEntity,
} from '../entities/dynamic-property-config.entity';
import { DynamicPropertyConfigService } from '../services/dynamic-property-config.service';

@ApiTags('Dynamic Property Config')
@ApiBearerAuth('access-token')
@Roles(ROLE_MANAGER, ROLE_ADMIN)
@Controller('dynamic-property-configs')
@ApiExtraModels(DynamicPropertyConfig)
export class DynamicPropertyConfigController extends ControllerBase<DynamicPropertyConfigEntity> {
    constructor(
        service: DynamicPropertyConfigService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            service,
            cacheManager,
            'DynamicPropertyConfigController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a DynamicPropertyConfig' })
    @ApiCreatedResponse({ type: DynamicPropertyConfig })
    @ApiBadRequestResponse({ description: 'Validation error' })
    @ApiBody({ type: DynamicPropertyConfigDto })
    async create(
        @Body() dto: DynamicPropertyConfigDto,
    ): Promise<DynamicPropertyConfig> {
        return super.create(dto);
    }

    @Put(':id')
    @ApiOperation({ summary: 'Updates a DynamicPropertyConfig' })
    @ApiOkResponse({ type: DynamicPropertyConfig })
    @ApiBadRequestResponse({ description: 'Validation error' })
    @ApiNotFoundResponse({ description: 'DynamicPropertyConfig not found' })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: DynamicPropertyConfigDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: DynamicPropertyConfigDto,
    ): Promise<DynamicPropertyConfig> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a DynamicPropertyConfig' })
    @ApiNoContentResponse({ description: 'Successfully removed' })
    @ApiNotFoundResponse({ description: 'DynamicPropertyConfig not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves all DynamicPropertyConfigs' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(DynamicPropertyConfig) },
                },
                nextCursor: { type: 'string' },
            },
        },
    })
    @ApiQuery({ name: 'limit', required: false, type: Number })
    @ApiQuery({ name: 'offset', required: false, type: String })
    @ApiQuery({ name: 'sortBy', required: false, type: String })
    @ApiQuery({ name: 'sortOrder', required: false, enum: ['ASC', 'DESC'] })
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
    ): Promise<PaginatedResult<DynamicPropertyConfig>> {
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
    @ApiOperation({ summary: 'Retrieves one DynamicPropertyConfig' })
    @ApiOkResponse({ type: DynamicPropertyConfig })
    @ApiNotFoundResponse({ description: 'DynamicPropertyConfig not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<DynamicPropertyConfig> {
        return super.findOne(id);
    }
}
