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
    Put,
    Query,
} from '@nestjs/common';
import {
    ApiBadRequestResponse,
    ApiBearerAuth,
    ApiBody,
    ApiConflictResponse,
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
import { ReadControllerBase } from '../../../common/base/read-controller.base';
import { Roles } from '../../../common/decorators/PublicRole';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';
import { SettingDto } from '../dto/setting.dto';
import { Setting, SettingEntity } from '../entities/setting.entity';
import { SettingsService } from '../services/settings.service';

/**
 * Settings are one fixed set of rows, one per registered key, created at
 * bootstrap. Every role reads them (`GET /`, `GET :id`), and an admin edits a
 * value (`PUT :id`). There's no create or delete route, so this extends
 * `ReadControllerBase` (whose subclass `ControllerBase` would route both).
 */
@ApiTags('Settings')
@ApiBearerAuth('access-token')
@Roles(ROLE_STAFF, ROLE_MANAGER, ROLE_ADMIN)
@Controller('settings')
@ApiExtraModels(Setting)
export class SettingsController extends ReadControllerBase<SettingEntity> {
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

    @Put(':id')
    @Roles(ROLE_ADMIN)
    @ApiOperation({ summary: "Updates a Setting's value (admin only)" })
    @ApiOkResponse({
        description: 'Setting successfully updated',
        type: Setting,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiForbiddenResponse({ description: 'Caller is not an admin' })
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
        return this.settingsService.update(id, dto);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves every Setting' })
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
    async findAll(
        @Query('relations') rawRelations?: string | string[],
        @Query('limit') limit?: number,
        @Query('offset') cursor?: string,
        @Query('sortBy') sortBy?: string,
        @Query('sortOrder') sortOrder?: 'ASC' | 'DESC',
    ): Promise<PaginatedResult<Setting>> {
        return super.findAll(rawRelations, limit, cursor, sortBy, sortOrder);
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
