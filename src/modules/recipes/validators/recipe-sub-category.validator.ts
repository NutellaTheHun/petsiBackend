import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NestedValidatorBase } from '../../../common/base/nested-validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateRecipeSubCategoryDto } from '../dto/recipe-sub-category/create-recipe-sub-category.dto';
import { NestedCreateRecipeSubCategoryDto } from '../dto/recipe-sub-category/nested-create-recipe-sub-category.dto';
import { NestedUpdateRecipeSubCategoryDto } from '../dto/recipe-sub-category/nested-update-recipe-sub-category.dto';
import { UpdateRecipeSubCategoryDto } from '../dto/recipe-sub-category/update-recipe-sub-category.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import {
    RecipeSubCategory,
    RecipeSubCategoryEntity,
} from '../entities/recipe-sub-category.entity';
import { RecipeSubCategoryValidatorIdentity } from './identities/recipe-sub-category.validator.identity.interface';

/**
 * A standalone sub-category belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and on create its parent category must be
 * in that business. A nested sub-category takes its parent's business, so it
 * gets neither check. Names are unique within the parent category.
 */
@Injectable()
export class RecipeSubCategoryValidator extends NestedValidatorBase<
    RecipeSubCategoryEntity,
    RecipeSubCategoryValidatorIdentity
> {
    constructor(
        @InjectRepository(RecipeSubCategory)
        private readonly repo: Repository<RecipeSubCategory>,

        @InjectRepository(RecipeCategory)
        private readonly recipeCategoryRepo: Repository<RecipeCategory>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'RecipeSubCategory', requestContextService);
    }

    protected async validateIdentity(
        identity: RecipeSubCategoryValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        const scope = identity.businessScope;
        if (scope) {
            await this.helper.enforceBusinessScope(
                scope,
                this.businessRepo,
                errorMap,
            );
        }

        if (identity.parentCategoryId !== undefined) {
            if (scope?.isCreate && scope.businessId != null) {
                await this.helper.enforceSameBusiness(
                    scope.businessId,
                    [
                        {
                            field: 'parentCategory',
                            repo: this.recipeCategoryRepo,
                            id: identity.parentCategoryId,
                        },
                    ],
                    errorMap,
                );
            } else {
                await this.helper.enforceExists(
                    identity.parentCategoryId,
                    this.recipeCategoryRepo,
                    'parentCategory',
                    errorMap,
                );
            }
        }

        if (identity.name && identity.parentCategoryId) {
            const parentCategory = await this.recipeCategoryRepo.findOne({
                where: { id: identity.parentCategoryId },
                relations: ['subCategories'],
            });
            // A missing parent is already reported above.
            if (!parentCategory) {
                return errorMap;
            }
            if (identity.name === parentCategory.name) {
                errorMap.addError('CONFLICTING_VALUES', undefined, ['name']);
            }
            const duplicateSubCategories = parentCategory.subCategories.filter(
                (sc) => sc.name === identity.name,
            );
            for (const duplicateSubCategory of duplicateSubCategories) {
                if (duplicateSubCategory.id !== id) {
                    errorMap.addError('ALREADY_EXISTS', undefined, ['name']);
                }
            }
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto:
            | CreateRecipeSubCategoryDto
            | UpdateRecipeSubCategoryDto
            | NestedCreateRecipeSubCategoryDto
            | NestedUpdateRecipeSubCategoryDto,
        id: number | string,
    ): Promise<RecipeSubCategoryValidatorIdentity> {
        let parentCategoryId: number | undefined;
        if (dto instanceof CreateRecipeSubCategoryDto) {
            parentCategoryId = dto.parentCategoryId;
        } else if (dto instanceof NestedCreateRecipeSubCategoryDto) {
            parentCategoryId = undefined;
        } else {
            const currentSubCategory = await this.repo.findOne({
                where: { id: id as number },
                relations: ['parentCategory'],
            });
            if (!currentSubCategory) {
                throw new Error('Sub category not found');
            }
            parentCategoryId = currentSubCategory.parentCategory.id;
        }
        const isStandalone =
            dto instanceof CreateRecipeSubCategoryDto ||
            dto instanceof UpdateRecipeSubCategoryDto;
        return {
            businessScope: isStandalone
                ? await this.resolveBusinessScope(dto, id)
                : undefined,
            id:
                dto instanceof NestedUpdateRecipeSubCategoryDto
                    ? dto.id
                    : undefined,
            createId:
                dto instanceof NestedCreateRecipeSubCategoryDto
                    ? dto.createId
                    : undefined,
            name: dto.name,
            parentCategoryId: parentCategoryId,
        };
    }
}
