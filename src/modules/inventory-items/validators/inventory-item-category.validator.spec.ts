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
import { CreateInventoryItemCategoryDto } from '../dto/inventory-item-category/create-inventory-item-category.dto';
import { UpdateInventoryItemCategoryDto } from '../dto/inventory-item-category/update-inventory-item-category.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemCategoryValidator } from './inventory-item-category.validator';

const P = `t${Date.now()}`;

describe('inventory item category validator', () => {
    let testingUtil: InventoryItemTestingUtil;

    let validator: InventoryItemCategoryValidator;
    let repo: Repository<InventoryItemCategory>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let categories: InventoryItemCategory[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        validator = module.get<InventoryItemCategoryValidator>(
            InventoryItemCategoryValidator,
        );
        repo = module.get(getRepositoryToken(InventoryItemCategory));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ categories } = await testingUtil.seedCategories(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(categories.map((row) => row.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    it('successfully validate create: no validation errors', async () => {
        const dto = plainToInstance(CreateInventoryItemCategoryDto, {
            name: `${P}-new-category`,
            businessId: business.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists in the same business', async () => {
        const dto = plainToInstance(CreateInventoryItemCategoryDto, {
            name: categories[0].name,
            businessId: business.id,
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
        const dto = plainToInstance(CreateInventoryItemCategoryDto, {
            name: categories[0].name,
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: businessId missing', async () => {
        const dto = plainToInstance(CreateInventoryItemCategoryDto, {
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
        const dto = plainToInstance(CreateInventoryItemCategoryDto, {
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

    it('successfully validate update: no validation errors', async () => {
        const dto = plainToInstance(UpdateInventoryItemCategoryDto, {
            name: `${P}-updated-category`,
        });
        const errors = await validator.validateDto(dto, categories[0].id);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const dto = plainToInstance(UpdateInventoryItemCategoryDto, {
            name: categories[1].name,
        });
        const errors = await validator.validateDto(dto, categories[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
        const dto = plainToInstance(UpdateInventoryItemCategoryDto, {
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, categories[0].id);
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
