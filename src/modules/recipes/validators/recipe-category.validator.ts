import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RecipeCategoryDto } from '../dto/recipe-category/recipe-category.dto';
import { RecipeSubCategoryRowDto } from '../dto/recipe-sub-category/recipe-sub-category-row.dto';
import {
    RecipeCategory,
    RecipeCategoryEntity,
} from '../entities/recipe-category.entity';
import {
    recipeSubCategoryKey,
    validateRecipeSubCategoryRow,
} from '../utils/recipe-sub-category-row';

/**
 * Validates the full `RecipeCategoryDto` against the stored category
 * (`ctx.stored`, loaded with its sub-categories by `ServiceBase.update`;
 * none on create).
 *
 * A recipe category belongs to one business, permanently
 * (`helper.enforceBusinessScope`: an echoed `businessId` passes, a changed
 * one is `IMMUTABLE_FIELD`), and its name is unique within that
 * business. Its sub-categories take the category's business.
 *
 * `subCategories` is the full set (see `RecipeSubCategoryRowDto`). Each row is
 * reported at its index: an `id` on create is `INCONSISTENT_STATE`, an `id`
 * that isn't a current sub-category of this category is `INVALID_REFERENCE`,
 * a row's own field errors come from `validateRecipeSubCategoryRow`, and rows
 * with the same name are `DUPLICATE_ITEMS` with their `indexes`.
 */
@Injectable()
export class RecipeCategoryValidator extends ValidatorBase<RecipeCategoryEntity> {
    constructor(
        @InjectRepository(RecipeCategory)
        private readonly repo: Repository<RecipeCategory>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'RecipeCategory', requestContextService);
    }

    protected async validateRequest(
        dto: RecipeCategoryDto,
        ctx: ValidatorContext<RecipeCategory>,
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
        // the uniqueness check to another business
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

        this.validateSubCategories(
            dto.subCategories ?? [],
            dto.name,
            stored,
            errorMap,
        );

        return errorMap;
    }

    /**
     * @param rows the incoming sub-category rows, in the order received
     * @param categoryName the category's name after the write
     * @param stored the stored category with its sub-categories; `undefined` on create
     */
    private validateSubCategories(
        rows: RecipeSubCategoryRowDto[],
        categoryName: string,
        stored: RecipeCategory | undefined,
        errorMap: ValidationErrorMap,
    ): void {
        const currentIds = new Set(
            (stored?.subCategories ?? []).map((s) => s.id),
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
                errorMap.addChild('subCategories', rowErrors);
            }

            validateRecipeSubCategoryRow({
                field: 'subCategories',
                index,
                row,
                current: owned ? { id: row.id } : undefined,
                categoryName,
                errorMap,
            });
        }

        this.helper.enforceNoDuplicateRows(
            rows,
            recipeSubCategoryKey,
            'subCategories',
            errorMap,
        );
    }
}
