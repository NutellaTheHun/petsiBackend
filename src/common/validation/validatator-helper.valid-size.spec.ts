import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ObjectLiteral, Repository } from 'typeorm';
import { Business } from '../../modules/businesses/entities/business.entity';
import { seedBusiness } from '../../modules/businesses/utils/business-test.util';
import { RecipeCategory } from '../../modules/recipes/entities/recipe-category.entity';
import { RecipeSubCategory } from '../../modules/recipes/entities/recipe-sub-category.entity';
import { getRecipeTestingModule } from '../../modules/recipes/utils/recipes-testing.module';
import { ValidatorHelper } from './validatator-helper';
import { ValidationErrorMap } from './validation-error';

/** The validated entity's fields the helper reports errors on. */
type Validated = ObjectLiteral & { category: unknown; subCategory: unknown };

const P = `t${Date.now()}`;

// A recipe category stands in for the parent, and its sub-categories for its
// sizes, as in RecipeValidator.
describe('ValidatorHelper.enforceValidSize', () => {
    const helper = new ValidatorHelper<Validated>();

    let businessRepo: Repository<Business>;
    let categoryRepo: Repository<RecipeCategory>;
    let subCategoryRepo: Repository<RecipeSubCategory>;

    let business: Business;
    let category: RecipeCategory;
    let otherCategory: RecipeCategory;
    let subCategory: RecipeSubCategory;
    let otherSubCategory: RecipeSubCategory;

    const check = (
        sizeId: number | null,
        parentId: number | null,
        errors = new ValidationErrorMap(),
    ) =>
        helper
            .enforceValidSize(
                sizeId,
                parentId,
                categoryRepo,
                'subCategories',
                'subCategory',
                'category',
                errors,
            )
            .then(() => errors);

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule();
        businessRepo = module.get(getRepositoryToken(Business));
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));

        business = await seedBusiness(businessRepo, P);
        category = await categoryRepo.save({
            name: `${P}-cat`,
            businessId: business.id,
        });
        otherCategory = await categoryRepo.save({
            name: `${P}-other-cat`,
            businessId: business.id,
        });
        subCategory = await subCategoryRepo.save({
            name: `${P}-sub`,
            businessId: business.id,
            parentCategory: category,
        });
        otherSubCategory = await subCategoryRepo.save({
            name: `${P}-other-sub`,
            businessId: business.id,
            parentCategory: otherCategory,
        });
    });

    afterAll(async () => {
        await subCategoryRepo.delete([subCategory.id, otherSubCategory.id]);
        await categoryRepo.delete([category.id, otherCategory.id]);
        await businessRepo.delete(business.id);
    });

    it("passes a size that is one of the parent's", async () => {
        const errors = await check(subCategory.id, category.id);
        expect(errors.isEmpty()).toBe(true);
    });

    it("adds INVALID_REFERENCE on the size field for a size that isn't the parent's", async () => {
        const errors = await check(otherSubCategory.id, category.id);
        expect(errors.errors).toEqual([
            expect.objectContaining({
                errorCode: 'INVALID_REFERENCE',
                fields: ['subCategory'],
            }),
        ]);
    });

    it('adds nothing when the parent row does not exist', async () => {
        const errors = await check(subCategory.id, 9_999_999);
        expect(errors.isEmpty()).toBe(true);
    });

    it('skips when the parent field already has an error', async () => {
        const errors = new ValidationErrorMap();
        errors.addError('REFERENCE_NOT_FOUND', undefined, ['category']);
        await check(otherSubCategory.id, category.id, errors);
        expect(errors.errors).toHaveLength(1);
    });

    it('skips when the size field already has an error', async () => {
        const errors = new ValidationErrorMap();
        errors.addError('REFERENCE_NOT_FOUND', undefined, ['subCategory']);
        await check(otherSubCategory.id, category.id, errors);
        expect(errors.errors).toHaveLength(1);
    });

    it('skips a null size or a null parent', async () => {
        expect((await check(null, category.id)).isEmpty()).toBe(true);
        expect((await check(otherSubCategory.id, null)).isEmpty()).toBe(true);
    });
});
