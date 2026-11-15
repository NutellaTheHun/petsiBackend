import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import {
    createValidationErrorPayload,
    ValidationErrorMap,
} from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { NestedCreateRecipeIngredientDto } from '../dto/recipe-ingredient/nested-create-recipe-ingredient.dto';
import { CreateRecipeDto } from '../dto/recipe/create-recipe.dto';
import { UpdateRecipeDto } from '../dto/recipe/update-recipe-dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe, RecipeEntity } from '../entities/recipe.entity';
import { RecipeIngredientValidatorIdentity } from './identities/recipe-ingredient.validator.identity.interface';
import { RecipeValidatorIdentity } from './identities/recipe.validator.identity.interface';
import { RecipeIngredientValidator } from './recipe-ingredient.validator';

/**
 * A recipe belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its category and sub-category must be in the same business
 * (`helper.enforceSameBusiness`), and so must each ingredient's inventory
 * item or sub-recipe (checked by `RecipeIngredientValidator`, which gets the
 * recipe's business).
 */
@Injectable()
export class RecipeValidator extends ValidatorBase<
    RecipeEntity,
    RecipeValidatorIdentity
> {
    constructor(
        @InjectRepository(Recipe)
        private readonly repo: Repository<Recipe>,
        @InjectRepository(RecipeCategory)
        private readonly recipeCategoryRepo: Repository<RecipeCategory>,

        private readonly ingredientValidator: RecipeIngredientValidator,

        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,

        @InjectRepository(RecipeSubCategory)
        private readonly recipeSubCategoryRepo: Repository<RecipeSubCategory>,

        @InjectRepository(RecipeIngredient)
        private readonly ingredientRepo: Repository<RecipeIngredient>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Recipe', requestContextService);
    }

    protected async validateIdentity(
        identity: RecipeValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            identity,
            this.businessRepo,
            errorMap,
        );

        const businessId = identity.existingBusinessId ?? identity.businessId;
        if (identity.name && businessId != null) {
            await this.helper.enforceUnique(
                identity.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId },
            );
        }

        await this.helper.enforceSameBusiness(
            businessId,
            [
                {
                    field: 'category',
                    repo: this.recipeCategoryRepo,
                    id: identity.categoryId,
                },
                {
                    field: 'subCategory',
                    repo: this.recipeSubCategoryRepo,
                    id: identity.subCategoryId,
                },
            ],
            errorMap,
        );

        if (
            identity.batchResultQuantity !== undefined &&
            identity.batchResultQuantity !== null
        ) {
            this.helper.enforcePositive(
                identity.batchResultQuantity,
                'batchResultQuantity',
                errorMap,
            );
        }

        if (
            identity.producedMenuItemId !== undefined &&
            identity.producedMenuItemId !== null
        ) {
            await this.helper.enforceExists(
                identity.producedMenuItemId,
                this.menuItemRepo,
                'producedMenuItem',
                errorMap,
            );
        }

        if (identity.salesPrice !== undefined && identity.salesPrice !== null) {
            this.helper.enforcePositive(
                identity.salesPrice,
                'salesPrice',
                errorMap,
            );
        }

        if (
            identity.servingSizeQuantity !== undefined &&
            identity.servingSizeQuantity !== null
        ) {
            this.helper.enforcePositive(
                identity.servingSizeQuantity,
                'servingSizeQuantity',
                errorMap,
            );
        }
        if (identity.subCategoryId && !identity.categoryId) {
            errorMap.addError('INVALID_REFERENCE', undefined, ['subCategory'], {
                value: identity.subCategoryId,
            });
        }

        if (identity.subCategoryId && identity.categoryId) {
            await this.helper.enforceValidSize(
                identity.subCategoryId,
                identity.categoryId,
                this.recipeCategoryRepo,
                'subCategories',
                'subCategory',
                errorMap,
            );
        }

        if (identity.batchResultQuantity || identity.batchResultUnit) {
            this.helper.enforceMutualRequired(
                identity,
                ['batchResultQuantity', 'batchResultUnit'],
                errorMap,
            );
        }

        if (identity.servingSizeQuantity || identity.servingSizeUnit) {
            this.helper.enforceMutualRequired(
                identity,
                ['servingSizeQuantity', 'servingSizeUnit'],
                errorMap,
            );
        }

        if (identity.ingredients && identity.ingredients.length) {
            await this.helper.enforceNestedOwnership(
                identity.ingredients,
                id,
                this.ingredientRepo,
                'parentRecipe',
                'ingredients',
                errorMap,
            );

            this.helper.enforceNoDuplicateElements(
                identity.ingredients,
                (ingredient) => ({
                    id: ingredient.id ?? ingredient.createId,
                    identity: `${ingredient.ingredientInventoryItem}:${ingredient.ingredientRecipe}`,
                }),
                'ingredients',
                errorMap,
            );

            for (const ingredient of identity.ingredients) {
                // An ingredient cannot be added to itself
                if (ingredient.ingredientRecipe === id) {
                    const errorPayload = createValidationErrorPayload(
                        'INCONSISTENT_STATE',
                        undefined,
                        ['ingredientRecipe'],
                    );
                    errorMap.addChild(
                        'ingredients',
                        new ValidationErrorMap(
                            ingredient.id ?? ingredient.createId,
                            [errorPayload],
                        ),
                    );
                }

                await this.ingredientValidator.validateNestedIdentity(
                    'ingredients',
                    { ...ingredient, businessId },
                    errorMap,
                );
            }
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateRecipeDto | UpdateRecipeDto,
        id: number | string,
    ): Promise<RecipeValidatorIdentity> {
        const ingredientIdentities: RecipeIngredientValidatorIdentity[] = [];
        if (dto.ingredients && dto.ingredients.length) {
            for (const ingredient of dto.ingredients) {
                const ingredientId =
                    ingredient instanceof NestedCreateRecipeIngredientDto
                        ? ingredient.createId
                        : ingredient.id;
                ingredientIdentities.push(
                    await this.ingredientValidator.resolveIdentity(
                        ingredient,
                        ingredientId,
                    ),
                );
            }
        }

        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            producedMenuItemId: dto.producedMenuItemId,
            batchResultQuantity: dto.batchResultQuantity,
            batchResultUnit: dto.batchResultUnit,
            servingSizeQuantity: dto.servingSizeQuantity,
            servingSizeUnit: dto.servingSizeUnit,
            salesPrice: dto.salesPrice,
            isIngredient: dto.isIngredient,
            categoryId: dto.categoryId,
            subCategoryId: dto.subCategoryId,
            ingredients: ingredientIdentities,
        } as RecipeValidatorIdentity;
    }
}
