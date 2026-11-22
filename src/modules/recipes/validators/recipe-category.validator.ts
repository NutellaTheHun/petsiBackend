import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateRecipeCategoryDto } from '../dto/recipe-category/create-recipe-category.dto';
import { UpdateRecipeCategoryDto } from '../dto/recipe-category/update-recipe-category.dto';
import {
    RecipeCategory,
    RecipeCategoryEntity,
} from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import {
    recipeSubCategoryKey,
    validateRecipeSubCategoryRow,
} from '../utils/recipe-sub-category-row';
import { RecipeCategoryValidatorIdentity } from './identities/recipe-category.validator.identity.interface';

/**
 * A recipe category belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its sub-categories take the category's business.
 *
 * `subCategories` is the full set (see `RecipeSubCategoryRowDto`). Each row is
 * reported at its index: an `id` on create is `INCONSISTENT_STATE`, an `id`
 * that isn't a current sub-category of this category is `INVALID_REFERENCE`,
 * a row's own field errors come from `validateRecipeSubCategoryRow`, and rows
 * with the same name are `DUPLICATE_ITEMS` with their `indexes`.
 */
@Injectable()
export class RecipeCategoryValidator extends ValidatorBase<
    RecipeCategoryEntity,
    RecipeCategoryValidatorIdentity
> {
    constructor(
        @InjectRepository(RecipeCategory)
        private readonly repo: Repository<RecipeCategory>,

        @InjectRepository(RecipeSubCategory)
        private readonly subCategoryRepo: Repository<RecipeSubCategory>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'RecipeCategory', requestContextService);
    }

    protected async validateIdentity(
        identity: RecipeCategoryValidatorIdentity,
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

        if (identity.subCategories !== undefined) {
            this.validateSubCategories(identity, errorMap);
        }

        return errorMap;
    }

    private validateSubCategories(
        identity: RecipeCategoryValidatorIdentity,
        errorMap: ValidationErrorMap,
    ): void {
        const rows = identity.subCategories ?? [];
        const currentIds = new Set(identity.currentSubCategoryIds);
        const categoryName = identity.name ?? identity.currentName;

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

    public async resolveIdentity(
        dto: CreateRecipeCategoryDto | UpdateRecipeCategoryDto,
        id: number | string,
    ): Promise<RecipeCategoryValidatorIdentity> {
        const isUpdate = typeof id === 'number';
        const current =
            isUpdate && dto.subCategories !== undefined
                ? await this.repo.findOne({
                      where: { id },
                      select: { id: true, name: true },
                      loadEagerRelations: false,
                  })
                : null;
        const currentSubCategoryIds = current
            ? (
                  await this.subCategoryRepo.find({
                      where: { parentCategory: { id: current.id } },
                      select: { id: true },
                      loadEagerRelations: false,
                  })
              ).map((s) => s.id)
            : [];

        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            currentName: current?.name,
            subCategories: dto.subCategories,
            currentSubCategoryIds,
        };
    }
}
