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
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { invalidateFindAllCache } from '../../../infrastructure/cache/cache.util';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateRecipeSubCategoryDto } from '../dto/recipe-sub-category/create-recipe-sub-category.dto';
import { UpdateRecipeSubCategoryDto } from '../dto/recipe-sub-category/update-recipe-sub-category.dto';
import {
    RecipeSubCategory,
    RecipeSubCategoryEntity,
} from '../entities/recipe-sub-category.entity';
import { RecipeSubCategoryService } from '../services/recipe-sub-category.service';

@ApiTags('Recipe Sub Category')
@ApiBearerAuth('access-token')
@Controller('recipe-sub-categories')
@ApiExtraModels(RecipeSubCategory)
export class RecipeSubCategoryController extends ControllerBase<RecipeSubCategoryEntity> {
    constructor(
        subCategoryService: RecipeSubCategoryService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            subCategoryService,
            cacheManager,
            'RecipeSubCategoryController',
            requestContextService,
            logger,
        );
    }

    /*@Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Recipe Sub Category' })
    @ApiCreatedResponse({
        description: 'Recipe Sub Category successfully created',
        type: RecipeSubCategory,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: CreateRecipeSubCategoryDto })*/
    async create(
        @Body() _dto: CreateRecipeSubCategoryDto,
    ): Promise<RecipeSubCategory> {
        throw new Error('Endpoint not available');
        /*const result = await super.create(dto);

        await invalidateFindAllCache('RecipeCategoryService', this.cacheManager);

        return result;*/
    }

    /*@Put(':id')
    @ApiOperation({ summary: 'Updates a Recipe Sub Category' })
    @ApiOkResponse({
        description: 'Recipe Sub Category successfully updated',
        type: RecipeSubCategory,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Recipe Sub Category to update not found.',
    })
    @ApiBody({ type: UpdateRecipeSubCategoryDto })*/
    async update(
        @Param('id', ParseIntPipe) _id: number,
        @Body() _dto: UpdateRecipeSubCategoryDto,
    ): Promise<RecipeSubCategory> {
        throw new Error('Endpoint not available');
        /*const result = super.update(id, dto);

        await invalidateFindAllCache('RecipeCategoryService', this.cacheManager);

        return result;*/
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Recipe Sub Category' })
    @ApiNoContentResponse({
        description: 'Recipe Sub Category successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Recipe Sub Category not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        const result = await super.remove(id);

        await invalidateFindAllCache(
            'RecipeCategoryService',
            this.cacheManager,
        );

        return result;
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Recipe Sub Categories' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(RecipeSubCategory) },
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
            - subCategoryName \n`,
    })
    @ApiQuery({
        name: 'sortOrder',
        required: false,
        enum: ['ASC', 'DESC'],
        description: 'Sort order: ASC or DESC',
    })
    @ApiQuery({
        name: 'filters',
        required: false,
        isArray: true,
        type: String,
        description: `Filterable fields. Use format: field=value. Available filters:\n
          - **parentCategory** (e.g., \`parentCategory=5\`)`,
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
    ): Promise<PaginatedResult<RecipeSubCategory>> {
        return super.findAll(
            rawRelations,
            limit,
            cursor,
            sortBy,
            sortOrder,
            undefined,
            filters,
            undefined,
            undefined,
            undefined,
            businessId,
        );
    }

    @Get(':id')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves one Recipe Sub Category' })
    @ApiOkResponse({
        description: 'Recipe Sub Category found',
        type: RecipeSubCategory,
    })
    @ApiNotFoundResponse({ description: 'Recipe Sub Category not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<RecipeSubCategory> {
        return super.findOne(id);
    }
}
