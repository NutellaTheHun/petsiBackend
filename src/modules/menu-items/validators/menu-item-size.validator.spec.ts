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
import { CreateMenuItemSizeDto } from '../dto/menu-item-size/create-menu-item-size.dto';
import { UpdateMenuItemSizeDto } from '../dto/menu-item-size/update-menu-item-size.dto';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MenuItemSizeValidator } from './menu-item-size.validator';

const P = `t${Date.now()}`;

describe('menu item size validator', () => {
    let testingUtil: MenuItemTestingUtil;
    let validator: MenuItemSizeValidator;
    let repo: Repository<MenuItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let sizes: MenuItemSize[];

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        validator = module.get<MenuItemSizeValidator>(MenuItemSizeValidator);
        repo = module.get(getRepositoryToken(MenuItemSize));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ sizes } = await testingUtil.seedSizes(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(sizes.map((row) => row.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    it('successfully validate create: no validation errors', async () => {
        const dto = plainToInstance(CreateMenuItemSizeDto, {
            name: `${P}-new-size`,
            businessId: business.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists in the same business', async () => {
        const dto = plainToInstance(CreateMenuItemSizeDto, {
            name: sizes[0].name,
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
        const dto = plainToInstance(CreateMenuItemSizeDto, {
            name: sizes[0].name,
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: businessId missing', async () => {
        const dto = plainToInstance(CreateMenuItemSizeDto, {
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
        const dto = plainToInstance(CreateMenuItemSizeDto, {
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
        const dto = plainToInstance(UpdateMenuItemSizeDto, {
            name: `${P}-updated-size`,
        });
        const errors = await validator.validateDto(dto, sizes[0].id);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const dto = plainToInstance(UpdateMenuItemSizeDto, {
            name: sizes[1].name,
        });
        const errors = await validator.validateDto(dto, sizes[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
        const dto = plainToInstance(UpdateMenuItemSizeDto, {
            businessId: otherBusiness.id,
        });
        const errors = await validator.validateDto(dto, sizes[0].id);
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
