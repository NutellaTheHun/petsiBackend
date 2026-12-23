import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
    Body,
    Controller,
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
    ApiForbiddenResponse,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiQuery,
    ApiTags,
    getSchemaPath,
} from '@nestjs/swagger';
import { Cache } from 'cache-manager';
import { PinoLogger } from 'nestjs-pino';
import { ControllerBase } from '../../../common/base/controller.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { Roles } from '../../../common/decorators/PublicRole';
import { RequestContextService } from '../../request-context/RequestContextService';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { BusinessDto } from '../dto/business.dto';
import { Business, BusinessEntity } from '../entities/business.entity';
import { BusinessService } from '../services/business.service';

/**
 * List and get are open to any authenticated user (no `@Roles`); create and
 * update are admin-only. There is deliberately no delete route: `remove` is
 * overridden without a route decorator, which hides `ControllerBase`'s
 * `DELETE :id`.
 */
@ApiTags('Business')
@ApiBearerAuth('access-token')
@Controller('businesses')
@ApiExtraModels(Business)
export class BusinessController extends ControllerBase<BusinessEntity> {
    constructor(
        businessService: BusinessService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            businessService,
            cacheManager,
            'BusinessController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @Roles(ROLE_ADMIN)
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Business (admin only)' })
    @ApiCreatedResponse({
        description: 'Business successfully created',
        type: Business,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiForbiddenResponse({ description: 'Caller is not an admin' })
    @ApiBody({ type: BusinessDto })
    async create(@Body() dto: BusinessDto): Promise<Business> {
        return super.create(dto);
    }

    @Put(':id')
    @Roles(ROLE_ADMIN)
    @ApiOperation({ summary: 'Renames a Business (admin only)' })
    @ApiOkResponse({
        description: 'Business successfully updated',
        type: Business,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiForbiddenResponse({ description: 'Caller is not an admin' })
    @ApiNotFoundResponse({ description: 'Business to update not found.' })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: BusinessDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: BusinessDto,
    ): Promise<Business> {
        return super.update(id, dto);
    }

    /** Not routed: a business is never deleted. */
    remove(_id: number): Promise<void> {
        return Promise.reject(new Error('Businesses cannot be deleted'));
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Businesses' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(Business) },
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
    ): Promise<PaginatedResult<Business>> {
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
    @ApiOperation({ summary: 'Retrieves one Business' })
    @ApiOkResponse({ description: 'Business found', type: Business })
    @ApiNotFoundResponse({ description: 'Business not found' })
    async findOne(@Param('id', ParseIntPipe) id: number): Promise<Business> {
        return super.findOne(id);
    }
}
