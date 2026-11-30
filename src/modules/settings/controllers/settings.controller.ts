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
import { LocationScope } from '../../../common/decorators/LocationScope';
import { Roles } from '../../../common/decorators/PublicRole';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { OwnerGuard } from '../../../common/guards/owner.guard';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';
import { EffectiveSettingDto } from '../dto/effective-setting.dto';
import { SettingDto } from '../dto/setting.dto';
import { Setting, SettingEntity } from '../entities/setting.entity';
import { SettingsService } from '../services/settings.service';

/**
 * Settings are global defaults (`businessId` omitted/null) plus per-business
 * overrides. Every write (create, update, delete) is owner-only through
 * `OwnerGuard`: a per-location admin or manager can't change a value that
 * applies to a whole business or to both. Raw row reads (`GET /`, `GET :id`)
 * need the admin role at some location (the owner passes too). The
 * effective-settings read is keyed by location and takes any role at that
 * location (`@LocationScope('query', 'locationId')`; the service re-checks
 * it). Without a `locationId` it returns the global defaults, which only the
 * owner gets past the location scope for.
 */
@ApiTags('Settings')
@ApiBearerAuth('access-token')
@Roles(ROLE_ADMIN)
@Controller('settings')
@ApiExtraModels(Setting)
export class SettingsController extends ControllerBase<SettingEntity> {
    constructor(
        private readonly settingsService: SettingsService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            settingsService,
            cacheManager,
            'SettingsController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @UseGuards(OwnerGuard)
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({
        summary:
            'Creates a Setting (global default if businessId is null, business override otherwise; owner only)',
    })
    @ApiCreatedResponse({
        description: 'Setting successfully created',
        type: Setting,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiForbiddenResponse({ description: 'Caller is not the owner' })
    @ApiBody({ type: SettingDto })
    async create(@Body() dto: SettingDto): Promise<Setting> {
        return super.create(dto);
    }

    @Put(':id')
    @UseGuards(OwnerGuard)
    @ApiOperation({ summary: "Updates a Setting's value (owner only)" })
    @ApiOkResponse({
        description: 'Setting successfully updated',
        type: Setting,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiForbiddenResponse({ description: 'Caller is not the owner' })
    @ApiNotFoundResponse({ description: 'Setting to update not found.' })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: SettingDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: SettingDto,
    ): Promise<Setting> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @UseGuards(OwnerGuard)
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({
        summary:
            'Removes a business override, after which that business falls back to the global default (owner only)',
    })
    @ApiNoContentResponse({ description: 'Setting successfully removed' })
    @ApiBadRequestResponse({
        description: 'The setting is a global default, which cannot be removed',
    })
    @ApiForbiddenResponse({ description: 'Caller is not the owner' })
    @ApiNotFoundResponse({ description: 'Setting not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get('effective')
    @HttpCode(HttpStatus.OK)
    @Roles(ROLE_STAFF, ROLE_MANAGER, ROLE_ADMIN)
    @LocationScope('query', 'locationId')
    @ApiOperation({
        summary:
            'Returns the effective settings for one location in a single call: the global defaults with the location business overrides applied',
    })
    @ApiOkResponse({
        description: 'Effective settings',
        type: EffectiveSettingDto,
        isArray: true,
    })
    @ApiQuery({ name: 'locationId', required: false, type: Number })
    async getEffective(
        @Query('locationId') locationId?: number,
    ): Promise<EffectiveSettingDto[]> {
        return this.settingsService.getEffectiveSettings(
            locationId != null ? Number(locationId) : undefined,
        );
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Settings (raw rows)' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(Setting) },
                },
                nextCursor: { type: 'string', example: '2' },
            },
        },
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
    ): Promise<PaginatedResult<Setting>> {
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
    @ApiOperation({ summary: 'Retrieves one Setting' })
    @ApiOkResponse({ description: 'Setting found', type: Setting })
    @ApiNotFoundResponse({ description: 'Setting not found' })
    async findOne(@Param('id', ParseIntPipe) id: number): Promise<Setting> {
        return super.findOne(id);
    }
}
