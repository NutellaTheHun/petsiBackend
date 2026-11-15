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
import { CreateRecipeIngredientDto } from '../dto/recipe-ingredient/create-recipe-ingredient.dto';
import { UpdateRecipeIngredientDto } from '../dto/recipe-ingredient/update-recipe-ingedient.dto';
import {
    RecipeIngredient,
    RecipeIngredientEntity,
} from '../entities/recipe-ingredient.entity';
import { RecipeIngredientService } from '../services/recipe-ingredient.service';

@ApiTags('Recipe Ingredient')
@ApiBearerAuth('access-token')
@Controller('recipe-ingredients')
@ApiExtraModels(RecipeIngredient)
export class RecipeIngredientController extends ControllerBase<RecipeIngredientEntity> {
    constructor(
        ingredientService: RecipeIngredientService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        logger: PinoLogger,
        requestContextService: RequestContextService,
    ) {
        super(
            ingredientService,
            cacheManager,
            'RecipeIngredientController',
            requestContextService,
            logger,
        );
    }

    /*@Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Creates a Recipe Ingredient' })
    @ApiCreatedResponse({
        description: 'Recipe Ingredient successfully created',
        type: RecipeIngredient,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiBody({ type: CreateRecipeIngredientDto })*/
    async create(
        @Body() _dto: CreateRecipeIngredientDto,
    ): Promise<RecipeIngredient> {
        throw new Error('Endpoint not available');
        /*const result = await super.create(dto);

        await invalidateFindAllCache('RecipeService', this.cacheManager);

        return result;*/
    }

    /*@Put(':id')
    @ApiOperation({ summary: 'Updates a Recipe Ingredient' })
    @ApiOkResponse({
        description: 'Recipe Ingredient successfully updated',
        type: RecipeIngredient,
    })
    @ApiBadRequestResponse({ description: 'Bad request (validation error)' })
    @ApiNotFoundResponse({
        description: 'Recipe Ingredient to update not found.',
    })
    @ApiBody({ type: UpdateRecipeIngredientDto })*/
    async update(
        @Param('id', ParseIntPipe) _id: number,
        @Body() _dto: UpdateRecipeIngredientDto,
    ): Promise<RecipeIngredient> {
        throw new Error('Endpoint not available');
        /*const result = await super.update(id, dto);

        await invalidateFindAllCache('RecipeService', this.cacheManager);

        return result;*/
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Removes a Recipe Ingredient' })
    @ApiNoContentResponse({
        description: 'Recipe Ingredient successfully removed',
    })
    @ApiNotFoundResponse({ description: 'Recipe Ingredient not found' })
    async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
        const result = await super.remove(id);

        await invalidateFindAllCache('RecipeService', this.cacheManager);

        return result;
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Retrieves an array of Recipe Ingredients' })
    @ApiOkResponse({
        schema: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    items: { $ref: getSchemaPath(RecipeIngredient) },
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
            - ingredient (by name)`,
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
          - **parentRecipe** (e.g., \`parentRecipe=5\`)`,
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
    ): Promise<PaginatedResult<RecipeIngredient>> {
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
    @ApiOperation({ summary: 'Retrieves one Recipe Ingredient' })
    @ApiOkResponse({
        description: 'Recipe Ingredient found',
        type: RecipeIngredient,
    })
    @ApiNotFoundResponse({ description: 'Recipe Ingredient not found' })
    async findOne(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<RecipeIngredient> {
        return super.findOne(id);
    }
}
