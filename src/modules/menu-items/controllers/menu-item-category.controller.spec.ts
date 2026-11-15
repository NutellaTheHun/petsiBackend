import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { CreateMenuItemCategoryDto } from '../dto/menu-item-category/create-menu-item-category.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MenuItemCategoryController } from './menu-item-category.controller';

const P = `t${Date.now()}`;

describe('menu item category controller', () => {
    let testingUtil: MenuItemTestingUtil;
    let controller: MenuItemCategoryController;
    let repo: Repository<MenuItemCategory>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let categories: MenuItemCategory[];

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        controller = module.get<MenuItemCategoryController>(
            MenuItemCategoryController,
        );
        repo = module.get(getRepositoryToken(MenuItemCategory));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ categories } = await testingUtil.seedCategories(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(categories.map((row) => row.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    it('create throws ValidationException when name already exists', async () => {
        const dto = plainToInstance(CreateMenuItemCategoryDto, {
            name: categories[0].name,
            businessId: business.id,
        });
        try {
            await controller.create(dto);
            throw new Error('expected ValidationException');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidationException);
            const err = e as ValidationException;
            expectValidationErrorPayload(
                err.errors,
                [],
                createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                    'name',
                ]),
            );
        }
    });

    it('remove deletes created category then findOne fails', async () => {
        const created = await controller.create(
            plainToInstance(CreateMenuItemCategoryDto, {
                name: `${P}-to-remove`,
                businessId: business.id,
            }),
        );
        await controller.remove(created.id);
        await expect(controller.findOne(created.id)).rejects.toThrow(
            NotFoundException,
        );
    });
});
