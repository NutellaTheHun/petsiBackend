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
    UseGuards,
} from '@nestjs/common';
import {
    ApiBadRequestResponse,
    ApiBearerAuth,
    ApiBody,
    ApiConflictResponse,
    ApiCreatedResponse,
    ApiExtraModels,
    ApiForbiddenResponse,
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
import { OwnerGuard } from '../../../common/guards/owner.guard';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { LocationDto } from '../dto/location.dto';
import { Location, LocationEntity } from '../entities/location.entity';
import { LocationService } from '../services/location.service';

@ApiTags('Location')
@ApiBearerAuth('access-token')
@Roles(ROLE_ADMIN)
@Controller('locations')
@ApiExtraModels(Location)
export class LocationController extends ControllerBase<LocationEntity> {
    constructor(
        locationService: LocationService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            locationService,
            cacheManager,
            'LocationController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @UseGuards(OwnerGuard)
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({
        summary: 'Creates a Location (owner only)',
        description:
            'Owner only. `businessId` is required and permanent: the update DTO has no `businessId`.',
    })
    @ApiForbiddenResponse({ description: 'Caller is not the owner' })
    @ApiCreatedResponse({
        description: 'Location successfully created',
        type: Location,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: LocationDto })
    async create(@Body() dto: LocationDto): Promise<Location> {
        return super.create(dto);
    }

    @Put(':id')
    @ApiOperation({ summary: 'Updates a Location' })
    @ApiOkResponse({
        description: 'Location successfully updated',
        type: Location,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({ description: 'Location to update not found.' })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: LocationDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: LocationDto,
    ): Promise<Location> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Location' })
    @ApiNoContentResponse({ description: 'Location successfully removed' })
    @ApiNotFoundResponse({ description: 'Location not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Locations' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(Location) },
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
    @ApiQuery({ name: 'search', required: false, type: String })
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
    ): Promise<PaginatedResult<Location>> {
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
    @ApiOperation({ summary: 'Retrieves one Location' })
    @ApiOkResponse({ description: 'Location found', type: Location })
    @ApiNotFoundResponse({ description: 'Location not found' })
    async findOne(@Param('id', ParseIntPipe) id: number): Promise<Location> {
        return super.findOne(id);
    }
}
