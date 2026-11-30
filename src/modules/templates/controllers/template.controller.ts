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
import { Roles } from '../../../common/decorators/PublicRole';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';
import { TemplateDto } from '../dto/template/template.dto';
import { Template, TemplateEntity } from '../entities/template.entity';
import { TemplateService } from '../services/template.service';

@ApiTags('Template')
@ApiBearerAuth('access-token')
@Roles(ROLE_STAFF, ROLE_MANAGER, ROLE_ADMIN)
@Controller('templates')
@ApiExtraModels(Template)
export class TemplateController extends ControllerBase<TemplateEntity> {
    constructor(
        templateService: TemplateService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            templateService,
            cacheManager,
            'TemplateController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Template' })
    @ApiCreatedResponse({
        description: 'Template successfully created',
        type: Template,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: TemplateDto })
    async create(@Body() dto: TemplateDto): Promise<Template> {
        return super.create(dto);
    }

    @Put(':id')
    @ApiOperation({ summary: 'Updates a Template' })
    @ApiOkResponse({
        description: 'Template successfully updated',
        type: Template,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({ description: 'Template to update not found.' })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: TemplateDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: TemplateDto,
    ): Promise<Template> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Template' })
    @ApiNoContentResponse({ description: 'Template successfully removed' })
    @ApiNotFoundResponse({ description: 'Template not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Templates' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(Template) },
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
            - templateName`,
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
    ): Promise<PaginatedResult<Template>> {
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
    @ApiOperation({ summary: 'Retrieves one Template' })
    @ApiOkResponse({ description: 'Template found', type: Template })
    @ApiNotFoundResponse({ description: 'Template not found' })
    async findOne(@Param('id', ParseIntPipe) id: number): Promise<Template> {
        return super.findOne(id);
    }
}
