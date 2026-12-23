import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RecipeIngredientRowDto } from '../dto/recipe-ingredient/recipe-ingredient-row.dto';
import { RecipeDto } from '../dto/recipe/recipe.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { Recipe, RecipeEntity } from '../entities/recipe.entity';
import {
    recipeIngredientKey,
    validateRecipeIngredientRow,
} from '../utils/recipe-ingredient-row';

/**
 * Validates the full `RecipeDto` against the stored recipe (`ctx.stored`,
 * loaded with its ingredients by `ServiceBase.update`; none on create).
 *
 * A recipe belongs to one business, permanently
 * (`helper.enforceBusinessScope`: an echoed `businessId` passes, a changed
 * one is `IMMUTABLE_FIELD`), and its name is unique within that
 * business. Its category and sub-category must exist (global lookups). Its
 * produced menu item must be in the same business
 * (`helper.enforceSameBusiness`), and so must each ingredient's sub-recipe
 * (checked by the ingredient row validator, which gets the recipe's
 * business). An ingredient's inventory item is global and only has to exist.
 *
 * `ingredients` is the full set (see `RecipeIngredientRowDto`). Each row is
 * reported at its index: an `id` on create is `INCONSISTENT_STATE`, an `id`
 * that isn't a current ingredient of this recipe is `INVALID_REFERENCE`, a
 * row's own field errors come from `validateRecipeIngredientRow`, and rows
 * naming the same inventory item or sub-recipe are `DUPLICATE_ITEMS` with
 * their `indexes`.
 */
@Injectable()
export class RecipeValidator extends ValidatorBase<RecipeEntity> {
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

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Recipe', requestContextService);
    }

    protected async validateRequest(
        dto: RecipeDto,
        ctx: ValidatorContext<Recipe>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            {
                businessId: dto.businessId,
                existingBusinessId: stored?.businessId,
                isCreate: !stored,
            },
            this.businessRepo,
            errorMap,
        );

        // the stored business on update, so a rejected change can't widen
        // the checks below to another business
        const businessId = stored?.businessId ?? dto.businessId;
        if (businessId != null) {
            await this.helper.enforceUnique(
                dto.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId },
            );
        }

        if (dto.categoryId != null) {
            await this.helper.enforceExists(
                dto.categoryId,
                this.recipeCategoryRepo,
                'category',
                errorMap,
            );
        }
        if (dto.subCategoryId != null) {
            await this.helper.enforceExists(
                dto.subCategoryId,
                this.recipeSubCategoryRepo,
                'subCategory',
                errorMap,
            );
        }

        await this.helper.enforceSameBusiness(
            businessId,
            [
                {
                    field: 'producedMenuItem',
                    repo: this.menuItemRepo,
                    id: dto.producedMenuItemId,
                },
            ],
            errorMap,
        );

        if (dto.batchResultQuantity !== null) {
            this.helper.enforcePositive(
                dto.batchResultQuantity,
                'batchResultQuantity',
                errorMap,
            );
        }

        if (dto.salesPrice !== null) {
            this.helper.enforcePositive(dto.salesPrice, 'salesPrice', errorMap);
        }

        if (dto.servingSizeQuantity !== null) {
            this.helper.enforcePositive(
                dto.servingSizeQuantity,
                'servingSizeQuantity',
                errorMap,
            );
        }

        if (dto.subCategoryId && !dto.categoryId) {
            errorMap.addError('INVALID_REFERENCE', undefined, ['subCategory'], {
                value: dto.subCategoryId,
            });
        }

        if (dto.subCategoryId && dto.categoryId) {
            await this.helper.enforceValidSize(
                dto.subCategoryId,
                dto.categoryId,
                this.recipeCategoryRepo,
                'subCategories',
                'subCategory',
                'category',
                errorMap,
            );
        }

        // each quantity/unit pair is all-or-nothing
        for (const pair of [
            ['batchResultQuantity', 'batchResultUnit'],
            ['servingSizeQuantity', 'servingSizeUnit'],
        ] as const) {
            if ((dto[pair[0]] == null) !== (dto[pair[1]] == null)) {
                errorMap.addError('CONFLICTING_VALUES', undefined, [...pair]);
            }
        }

        await this.validateIngredients(
            dto.ingredients ?? [],
            stored,
            businessId,
            errorMap,
        );

        return errorMap;
    }

    /**
     * @param rows the incoming ingredient rows, in the order received
     * @param stored the stored recipe with its ingredients; `undefined` on create
     */
    private async validateIngredients(
        rows: RecipeIngredientRowDto[],
        stored: Recipe | undefined,
        businessId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const currentIds = new Set(
            (stored?.ingredients ?? []).map((i) => i.id),
        );

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const owned = row.id != null && currentIds.has(row.id);
            if (row.id != null && !owned) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    stored ? 'INVALID_REFERENCE' : 'INCONSISTENT_STATE',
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
                recipeId: stored?.id,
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
}
