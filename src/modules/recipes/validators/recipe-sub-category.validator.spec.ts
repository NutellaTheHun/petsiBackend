import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { CreateRecipeSubCategoryDto } from '../dto/recipe-sub-category/create-recipe-sub-category.dto';
import { UpdateRecipeSubCategoryDto } from '../dto/recipe-sub-category/update-recipe-sub-category.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';
import { RecipeSubCategoryValidator } from './recipe-sub-category.validator';

const P = `t${Date.now()}`;

describe('recipe sub category validator', () => {
    let testingUtil: RecipeTestUtil;
    let testCtx: DatabaseTestContext;

    let validator: RecipeSubCategoryValidator;
    let subCategoryRepo: Repository<RecipeSubCategory>;
    let categoryRepo: Repository<RecipeCategory>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let otherCategories: RecipeCategory[];
    let categories: RecipeCategory[];
    let subCategories: RecipeSubCategory[];

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule();
        testingUtil = module.get<RecipeTestUtil>(RecipeTestUtil);
        validator = module.get<RecipeSubCategoryValidator>(
            RecipeSubCategoryValidator,
        );
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ categories, subCategories } = await testingUtil.seedSubCategories(
            P,
            business.id,
        ));
        ({ categories: otherCategories } = await testingUtil.seedCategories(
            P,
            otherBusiness.id,
        ));
    });

    afterAll(async () => {
        await subCategoryRepo.delete(subCategories.map((s) => s.id));
        await categoryRepo.delete([
            ...categories.map((c) => c.id),
            ...otherCategories.map((c) => c.id),
        ]);
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    // Create Validation Tests
    it('successfully validate create: no validation errors', async () => {
        const dto: CreateRecipeSubCategoryDto = plainToInstance(
            CreateRecipeSubCategoryDto,
            {
                businessId: business.id,
                name: `${P}-new-sub-category`,
                parentCategoryId: categories[0].id,
            },
        );

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists within parent category', async () => {
        const parentCategory = await categoryRepo.findOneOrFail({
            where: { id: categories[0].id },
            relations: ['subCategories'],
        });

        const dto: CreateRecipeSubCategoryDto = plainToInstance(
            CreateRecipeSubCategoryDto,
            {
                businessId: business.id,
                name: parentCategory.subCategories[0].name,
                parentCategoryId: parentCategory.id,
            },
        );

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('successfully validate create: same name in another business', async () => {
        const dto = plainToInstance(CreateRecipeSubCategoryDto, {
            name: subCategories[0].name,
            parentCategoryId: otherCategories[0].id,
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: businessId missing', async () => {
        const dto = plainToInstance(CreateRecipeSubCategoryDto, {
            name: `${P}-no-business`,
            parentCategoryId: categories[0].id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                'businessId',
            ]),
        );
    });

    it('fail validate create: parent category belongs to another business', async () => {
        const dto = plainToInstance(CreateRecipeSubCategoryDto, {
            name: `${P}-cross-business-sub`,
            parentCategoryId: otherCategories[0].id,
            businessId: business.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'parentCategory',
            ]),
        );
    });

    it('fail validate create: parent category does not exist', async () => {
        const dto = plainToInstance(CreateRecipeSubCategoryDto, {
            name: `${P}-orphan-sub`,
            parentCategoryId: 9_999_999,
            businessId: business.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'parentCategory',
            ]),
        );
    });

    it('fail validate create: name cannot be the same as the parent category name', async () => {
        const parentCategory = categories[0];

        const dto: CreateRecipeSubCategoryDto = plainToInstance(
            CreateRecipeSubCategoryDto,
            {
                businessId: business.id,
                name: parentCategory.name,
                parentCategoryId: parentCategory.id,
            },
        );

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'name',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update: no validation errors', async () => {
        const subCategoryToUpdate = subCategories[0];

        const dto: UpdateRecipeSubCategoryDto = plainToInstance(
            UpdateRecipeSubCategoryDto,
            {
                name: `${P}-updated-sub-category-name`,
            },
        );

        const errors = await validator.validateDto(dto, subCategoryToUpdate.id);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists within parent category', async () => {
        const subCategoryToUpdate = subCategories[0];
        const existingSubCategory = subCategories[1];

        const dto: UpdateRecipeSubCategoryDto = plainToInstance(
            UpdateRecipeSubCategoryDto,
            {
                name: existingSubCategory.name,
            },
        );

        const errors = await validator.validateDto(dto, subCategoryToUpdate.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: name cannot be the same as the parent category name', async () => {
        const subCategoryToUpdate = subCategories[0];
        const parentCategory = categories[0];

        const dto: UpdateRecipeSubCategoryDto = plainToInstance(
            UpdateRecipeSubCategoryDto,
            {
                name: parentCategory.name,
            },
        );

        const errors = await validator.validateDto(dto, subCategoryToUpdate.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'name',
            ]),
        );
    });

    it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
        const dto = plainToInstance(UpdateRecipeSubCategoryDto, {
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, subCategories[3].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'businessId',
            ]),
        );
    });
});
