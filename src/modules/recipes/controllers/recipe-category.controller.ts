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
import { RecipeCategoryDto } from '../dto/recipe-category/recipe-category.dto';
import {
    RecipeCategory,
    RecipeCategoryEntity,
} from '../entities/recipe-category.entity';
import { RecipeCategoryService } from '../services/recipe-category.service';

@ApiTags('Recipe Category')
@ApiBearerAuth('access-token')
@Controller('recipe-categories')
@ApiExtraModels(RecipeCategory)
export class RecipeCategoryController extends ControllerBase<RecipeCategoryEntity> {
    constructor(
        categoryService: RecipeCategoryService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            categoryService,
            cacheManager,
            'RecipeCategoryController',
            requestContextService,
            logger,
        );
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Recipe Category' })
    @ApiCreatedResponse({
        description: 'Recipe Category successfully created',
        type: RecipeCategory,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: RecipeCategoryDto })
    async create(@Body() dto: RecipeCategoryDto): Promise<RecipeCategory> {
        return super.create(dto);
    }

    @Put(':id')
    @ApiOperation({ summary: 'Updates a Recipe Category' })
    @ApiOkResponse({
        description: 'Recipe Category successfully updated',
        type: RecipeCategory,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Recipe Category to update not found.',
    })
    @ApiConflictResponse({
        description:
            'VERSION_CONFLICT: the sent version is stale; reload and reapply',
    })
    @ApiBody({ type: RecipeCategoryDto })
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: RecipeCategoryDto,
    ): Promise<RecipeCategory> {
        return super.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Recipe Category' })
    @ApiNoContentResponse({
        description: 'Recipe Category successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Recipe Category not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        return super.remove(id);
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Recipe Categories' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(RecipeCategory) },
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
        style: 'form',
        explode: true,
    })
    @ApiQuery({ name: 'limit', required: false, type: Number })
    @ApiQuery({ name: 'offset', required: false, type: String })
    @ApiQuery({
        name: 'sortBy',
        required: false,
        type: String,
        description: `Field to sort by. Available options:\n
            - categoryName`,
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
    ): Promise<PaginatedResult<RecipeCategory>> {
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
    @ApiOperation({ summary: 'Retrieves one Recipe Category' })
    @ApiOkResponse({
        description: 'Recipe Category found',
        type: RecipeCategory,
    })
    @ApiNotFoundResponse({ description: 'Recipe Category not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<RecipeCategory> {
        return super.findOne(id);
    }
}
