import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateRecipeCategoryDto } from '../dto/recipe-category/create-recipe-category.dto';
import { UpdateRecipeCategoryDto } from '../dto/recipe-category/update-recipe-category.dto';
import { NestedCreateRecipeSubCategoryDto } from '../dto/recipe-sub-category/nested-create-recipe-sub-category.dto';
import {
    RecipeCategory,
    RecipeCategoryEntity,
} from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { RecipeCategoryValidatorIdentity } from './identities/recipe-category.validator.identity.interface';
import { RecipeSubCategoryValidatorIdentity } from './identities/recipe-sub-category.validator.identity.interface';
import { RecipeSubCategoryValidator } from './recipe-sub-category.validator';

/**
 * A recipe category belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Nested sub-categories take the category's business.
 */
@Injectable()
export class RecipeCategoryValidator extends ValidatorBase<
    RecipeCategoryEntity,
    RecipeCategoryValidatorIdentity
> {
    constructor(
        @InjectRepository(RecipeCategory)
        private readonly repo: Repository<RecipeCategory>,

        private readonly subCategoryValidator: RecipeSubCategoryValidator,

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

        if (identity.subCategories && identity.subCategories.length) {
            await this.helper.enforceNestedOwnership(
                identity.subCategories,
                id,
                this.subCategoryRepo,
                'parentCategory',
                'subCategories',
                errorMap,
            );

            this.helper.enforceNoDuplicateElements(
                identity.subCategories,
                (item) => ({
                    id: item.id ?? item.createId,
                    identity: item.name ?? '',
                }),
                'subCategories',
                errorMap,
            );

            for (const subCategory of identity.subCategories) {
                await this.subCategoryValidator.validateNestedIdentity(
                    'subCategories',
                    subCategory,
                    errorMap,
                );
            }
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateRecipeCategoryDto | UpdateRecipeCategoryDto,
        id: number | string,
    ): Promise<RecipeCategoryValidatorIdentity> {
        const subCategories: RecipeSubCategoryValidatorIdentity[] = [];
        if (dto.subCategories && dto.subCategories.length) {
            for (const subCategory of dto.subCategories) {
                const subCategoryId =
                    subCategory instanceof NestedCreateRecipeSubCategoryDto
                        ? subCategory.createId
                        : subCategory.id;
                const resolved =
                    await this.subCategoryValidator.resolveIdentity(
                        subCategory,
                        subCategoryId,
                    );
                if (
                    dto instanceof UpdateRecipeCategoryDto &&
                    subCategory instanceof NestedCreateRecipeSubCategoryDto
                ) {
                    subCategories.push({
                        ...resolved,
                        parentCategoryId: id as number,
                    });
                    continue;
                }
                subCategories.push(resolved);
            }
        }
        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            subCategories: subCategories,
        };
    }
}
