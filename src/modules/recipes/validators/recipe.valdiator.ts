import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateRecipeDto } from '../dto/recipe/create-recipe.dto';
import { UpdateRecipeDto } from '../dto/recipe/update-recipe-dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeIngredient } from '../entities/recipe-ingredient.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe, RecipeEntity } from '../entities/recipe.entity';
import {
    recipeIngredientKey,
    validateRecipeIngredientRow,
} from '../utils/recipe-ingredient-row';
import { RecipeValidatorIdentity } from './identities/recipe.validator.identity.interface';

/**
 * A recipe belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its category, sub-category and produced menu item must be in the
 * same business (`helper.enforceSameBusiness`), and so must each
 * ingredient's inventory item or sub-recipe (checked by the ingredient row
 * validator, which gets the recipe's business).
 *
 * `ingredients` is the full set (see `RecipeIngredientRowDto`). Each row is
 * reported at its index: an `id` on create is `INCONSISTENT_STATE`, an `id`
 * that isn't a current ingredient of this recipe is `INVALID_REFERENCE`, a
 * row's own field errors come from `validateRecipeIngredientRow`, and rows
 * naming the same inventory item or sub-recipe are `DUPLICATE_ITEMS` with
 * their `indexes`.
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

        @InjectRepository(InventoryItem)
        private readonly inventoryItemRepo: Repository<InventoryItem>,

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
                {
                    field: 'producedMenuItem',
                    repo: this.menuItemRepo,
                    id: identity.producedMenuItemId,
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

        if (identity.ingredients !== undefined) {
            await this.validateIngredients(
                identity,
                businessId,
                typeof id === 'number' ? id : undefined,
                errorMap,
            );
        }

        return errorMap;
    }

    private async validateIngredients(
        identity: RecipeValidatorIdentity,
        businessId: number | undefined,
        recipeId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const rows = identity.ingredients ?? [];
        const currentIds = new Set(identity.currentIngredientIds);

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const owned = row.id != null && currentIds.has(row.id);
            if (row.id != null && !owned) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    identity.isCreate
                        ? 'INCONSISTENT_STATE'
                        : 'INVALID_REFERENCE',
                    undefined,
                    ['id'],
                    { value: row.id },
                );
                errorMap.addChild('ingredients', rowErrors);
            }

            await validateRecipeIngredientRow({
                field: 'ingredients',
                index,
                row,
                current: owned ? { id: row.id } : undefined,
                businessId,
                recipeId,
                inventoryItemRepo: this.inventoryItemRepo,
                recipeRepo: this.repo,
                errorMap,
            });
        }

        this.helper.enforceNoDuplicateRows(
            rows,
            recipeIngredientKey,
            'ingredients',
            errorMap,
        );
    }

    public async resolveIdentity(
        dto: CreateRecipeDto | UpdateRecipeDto,
        id: number | string,
    ): Promise<RecipeValidatorIdentity> {
        const currentIngredientIds =
            dto.ingredients !== undefined && typeof id === 'number'
                ? (
                      await this.ingredientRepo.find({
                          where: { parentRecipe: { id } },
                          select: { id: true },
                          loadEagerRelations: false,
                      })
                  ).map((i) => i.id)
                : [];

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
            ingredients: dto.ingredients,
            currentIngredientIds,
        } as RecipeValidatorIdentity;
    }
}
