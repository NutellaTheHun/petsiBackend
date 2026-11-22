import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { RecipeCategory } from '../entities/recipe-category.entity';
import { RecipeSubCategory } from '../entities/recipe-sub-category.entity';
import { RecipeTestUtil } from '../utils/recipe-test.util';
import { getRecipeTestingModule } from '../utils/recipes-testing.module';
import { RecipeSubCategoryService } from './recipe-sub-category.service';

const P = `t${Date.now()}`;

/** Read-only: sub-categories are written through the category (see recipe-category.service.spec). */
describe('recipe sub category service', () => {
    let subCategoryService: RecipeSubCategoryService;
    let testingUtil: RecipeTestUtil;

    let subCategoryRepo: Repository<RecipeSubCategory>;
    let categoryRepo: Repository<RecipeCategory>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: RecipeCategory[];
    let subCategories: RecipeSubCategory[];

    beforeAll(async () => {
        const module: TestingModule = await getRecipeTestingModule();
        testingUtil = module.get<RecipeTestUtil>(RecipeTestUtil);
        subCategoryService = module.get(RecipeSubCategoryService);
        subCategoryRepo = module.get(getRepositoryToken(RecipeSubCategory));
        categoryRepo = module.get(getRepositoryToken(RecipeCategory));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        ({ categories, subCategories } = await testingUtil.seedSubCategories(
            P,
            business.id,
        ));
    });

    afterAll(async () => {
        await subCategoryRepo.delete(subCategories.map((s) => s.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await businessRepo.delete(business.id);
    });

    it('should find seeded sub category in findAll results', async () => {
        const result = await subCategoryService.findAll({ limit: 100 });
        const found = result.items.find((s) => s.id === subCategories[0].id);
        expect(found).toBeDefined();
    });

    it('should find all recipe sub categories with filter by category', async () => {
        const result = await subCategoryService.findAll({
            filters: [`parentCategory=${categories[0].id}`],
            relations: ['parentCategory'],
            limit: 100,
        });
        const foundIds = result.items.map((s) => s.id);
        expect(foundIds).toEqual(
            expect.arrayContaining([subCategories[0].id, subCategories[1].id]),
        );
        expect(
            result.items.every(
                (s) => s.parentCategory?.id === categories[0].id,
            ),
        ).toBe(true);
    });

    it('should find one recipe sub category with relations', async () => {
        const result = await subCategoryService.findOne(subCategories[0].id, [
            'parentCategory',
            'recipes',
        ]);
        expect(result.id).toEqual(subCategories[0].id);
        expect(result.parentCategory).toBeDefined();
        expect(Array.isArray(result.recipes)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(subCategoryService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
