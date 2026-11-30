import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { RecipeCategoryDto } from '../dto/recipe-category/recipe-category.dto';
import { RecipeSubCategoryRowDto } from '../dto/recipe-sub-category/recipe-sub-category-row.dto';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { recipeCategoryToDto } from '../utils/entity-transformers/recipe-category.dto.transformer';
import { recipeSubCategoryToRowDto } from '../utils/entity-transformers/recipe-sub-category.dto.transformer';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';
import { RecipeCategoryValidator } from './recipe-category.validator';

const P = `t${Date.now()}`;

describe('recipe category validator', () => {
    let testingUtil: RecipeTestUtil;

    let validator: RecipeCategoryValidator;
    let categoryRepo: Repository<RecipeCategory>;
    let subCategoryRepo: Repository<RecipeSubCategory>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let categories: RecipeCategory[];
    let subCategories: RecipeSubCategory[];
    /** The seeded categories as `ServiceBase.update` loads them (with sub-categories). */
    let stored: RecipeCategory[];

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule();
        testingUtil = module.get<RecipeTestUtil>(RecipeTestUtil);
        validator = module.get<RecipeCategoryValidator>(
            RecipeCategoryValidator,
        );
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ categories, subCategories } = await testingUtil.seedSubCategories(
            P,
            business.id,
        ));
        stored = await Promise.all(
            categories.map((c) =>
                categoryRepo.findOneOrFail({
                    where: { id: c.id },
                    relations: ['subCategories'],
                }),
            ),
        );
    });

    afterAll(async () => {
        await subCategoryRepo.delete(subCategories.map((s) => s.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    /** The full DTO of seeded category `index`, with `merge` applied. */
    const updateOf = (index: number, merge: Partial<RecipeCategoryDto> = {}) =>
        recipeCategoryToDto(stored[index], merge);

    const row = (fields: { id?: number; name: string }) =>
        plainToInstance(RecipeSubCategoryRowDto, fields);

    /** Category A's current sub-categories (sub1, sub2), as echo rows. */
    const echoA = () =>
        subCategories.slice(0, 2).map((s) => recipeSubCategoryToRowDto(s));

    // Create Validation Tests
    it('successfully validate create: no validation errors', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            businessId: business.id,
            name: `${P}-new-category`,
            subCategories: [
                row({ name: `${P}-new-sub-1` }),
                row({ name: `${P}-new-sub-2` }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            businessId: business.id,
            name: categories[0].name,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('successfully validate create: same name in another business', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            name: categories[0].name,
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: businessId missing', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            name: `${P}-no-business`,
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

    it('fail validate create: business does not exist', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            name: `${P}-unknown-business`,
            businessId: 9_999_999,
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'businessId',
            ]),
        );
    });

    it('fail validate create: a row id is INCONSISTENT_STATE at its index', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            businessId: business.id,
            name: `${P}-create-with-id`,
            subCategories: [
                row({ name: `${P}-fresh` }),
                row({ id: subCategories[0].id, name: `${P}-stolen` }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'subCategories', index: 1 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'id',
            ]),
        );
    });

    it('fail validate create: duplicate names are DUPLICATE_ITEMS with indexes', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            businessId: business.id,
            name: `${P}-new-category-2`,
            subCategories: [
                row({ name: 'Duplicate Name' }),
                row({ name: `${P}-unique` }),
                row({ name: 'Duplicate Name' }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['subCategories'],
                [0, 2],
            ),
        );
    });

    it('fail validate create: a row named like the category is CONFLICTING_VALUES at its index', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            businessId: business.id,
            name: `${P}-same-name`,
            subCategories: [
                row({ name: `${P}-other` }),
                row({ name: `${P}-same-name` }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'subCategories', index: 1 }],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'name',
            ]),
        );
    });

    it('successfully validate create: subCategory name may match other categories', async () => {
        const dto = plainToInstance(RecipeCategoryDto, {
            businessId: business.id,
            name: `${P}-new-category-3`,
            subCategories: [row({ name: subCategories[0].name })],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    // Update Validation Tests
    it('successfully validate update: echoed rows plus a new row', async () => {
        const dto = updateOf(0, {
            name: `${P}-updated-category`,
            subCategories: [...echoA(), row({ name: `${P}-updated-new-sub` })],
        });

        const errors = await validator.validateDto(
            dto,
            stored[0].id,
            stored[0],
        );
        expect(errors).toBeNull();
    });

    it('successfully validate update: a new row may take the name of a sub-category it removes', async () => {
        const [, second] = echoA();
        const dto = updateOf(0, {
            subCategories: [second, row({ name: subCategories[0].name })],
        });

        const errors = await validator.validateDto(
            dto,
            stored[0].id,
            stored[0],
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const dto = updateOf(0, {
            name: categories[1].name,
            subCategories: [],
        });

        const errors = await validator.validateDto(
            dto,
            stored[0].id,
            stored[0],
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('successfully validate update: an echo passes', async () => {
        const errors = await validator.validateDto(
            updateOf(0),
            stored[0].id,
            stored[0],
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
        const dto = updateOf(2, {
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(
            dto,
            stored[2].id,
            stored[2],
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'businessId',
            ]),
        );
    });

    it("fail validate update: another category's sub-category id is INVALID_REFERENCE at its index", async () => {
        const echoed = echoA();
        const dto = updateOf(0, {
            subCategories: [
                ...echoed,
                // sub3 belongs to category B
                recipeSubCategoryToRowDto(subCategories[2]),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            stored[0].id,
            stored[0],
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'subCategories', index: echoed.length }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
    });

    it('fail validate update: duplicate names across existing and new rows report their indexes', async () => {
        const [first, second] = echoA();
        const dto = updateOf(0, {
            subCategories: [first, second, row({ name: first.name })],
        });

        const errors = await validator.validateDto(
            dto,
            stored[0].id,
            stored[0],
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['subCategories'],
                [0, 2],
            ),
        );
    });

    it("fail validate update: an existing row renamed to the category's name is CONFLICTING_VALUES at its index", async () => {
        const [first] = echoA();
        const dto = updateOf(0, {
            subCategories: [
                first,
                recipeSubCategoryToRowDto(subCategories[1], {
                    name: categories[0].name,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            stored[0].id,
            stored[0],
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'subCategories', index: 1 }],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'name',
            ]),
        );
    });
});
