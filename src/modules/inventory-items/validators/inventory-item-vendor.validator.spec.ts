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
import { CreateInventoryItemVendorDto } from '../dto/inventory-item-vendor/create-inventory-item-vendor.dto';
import { UpdateInventoryItemVendorDto } from '../dto/inventory-item-vendor/update-inventory-item-vendor.dto';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemVendorValidator } from './inventory-item-vendor.validator';

const P = `t${Date.now()}`;

describe('inventory item vendor validator', () => {
    let testingUtil: InventoryItemTestingUtil;

    let validator: InventoryItemVendorValidator;
    let repo: Repository<InventoryItemVendor>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let vendors: InventoryItemVendor[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        validator = module.get<InventoryItemVendorValidator>(
            InventoryItemVendorValidator,
        );
        repo = module.get(getRepositoryToken(InventoryItemVendor));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ vendors } = await testingUtil.seedVendors(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(vendors.map((row) => row.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    it('successfully validate create: no validation errors', async () => {
        const dto = plainToInstance(CreateInventoryItemVendorDto, {
            name: `${P}-new-vendor`,
            businessId: business.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists in the same business', async () => {
        const dto = plainToInstance(CreateInventoryItemVendorDto, {
            name: vendors[0].name,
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
        const dto = plainToInstance(CreateInventoryItemVendorDto, {
            name: vendors[0].name,
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: businessId missing', async () => {
        const dto = plainToInstance(CreateInventoryItemVendorDto, {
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
        const dto = plainToInstance(CreateInventoryItemVendorDto, {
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
        const dto = plainToInstance(UpdateInventoryItemVendorDto, {
            name: `${P}-updated-vendor`,
        });
        const errors = await validator.validateDto(dto, vendors[0].id);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const dto = plainToInstance(UpdateInventoryItemVendorDto, {
            name: vendors[1].name,
        });
        const errors = await validator.validateDto(dto, vendors[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
        const dto = plainToInstance(UpdateInventoryItemVendorDto, {
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, vendors[0].id);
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
