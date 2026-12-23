import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { InventoryItemSizeRowDto } from '../dto/inventory-item-size/inventory-item-size-row.dto';
import { InventoryItemDto } from '../dto/inventory-item/inventory-item.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemController } from './inventory-item.controller';

const P = `t${Date.now()}`;

describe('Inventory Item Controller', () => {
    let testingUtil: InventoryItemTestingUtil;
    let testCtx: DatabaseTestContext;
    let controller: InventoryItemController;

    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let packageRepo: Repository<InventoryItemPackage>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: InventoryItemCategory[];
    let vendors: InventoryItemVendor[];
    let packages: InventoryItemPackage[];
    let items: InventoryItem[];
    let sizes: InventoryItemSize[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        controller = module.get<InventoryItemController>(
            InventoryItemController,
        );

        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);

        ({ categories, vendors, packages, items, sizes } =
            await testingUtil.seedSizes(P, business.id));
    });

    afterAll(async () => {
        await sizeRepo.delete(sizes.map((s) => s.id));
        await itemRepo.delete(items.map((i) => i.id));
        await packageRepo.delete(packages.map((p) => p.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await vendorRepo.delete(vendors.map((v) => v.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('create throws ValidationException when name already exists', async () => {
        const dto = plainToInstance(InventoryItemDto, {
            businessId: business.id,
            name: items[0].name,
            categoryId: categories[3].id,
            vendorId: vendors[0].id,
            sizes: [],
        });
        try {
            await controller.create(dto);
            throw new Error('expected ValidationException');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidationException);
            const err = e as ValidationException;
            expectValidationErrorSize(err.errors, 1);
            expectValidationErrorPayload(
                err.errors,
                [],
                createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                    'name',
                ]),
            );
        }
    });

    it('remove deletes created item then findOne fails', async () => {
        const created = await controller.create(
            plainToInstance(InventoryItemDto, {
                businessId: business.id,
                name: `${P}-to-remove`,
                categoryId: categories[3].id,
                vendorId: vendors[0].id,
                sizes: [
                    plainToInstance(InventoryItemSizeRowDto, {
                        packageId: packages[0].id,
                        unit: 'lb',
                        measureAmount: 1,
                        cost: 1,
                    }),
                ],
            }),
        );
        await controller.remove(created.id);
        await expect(controller.findOne(created.id)).rejects.toThrow(
            NotFoundException,
        );
    });

    // The one test that the findAll cache key carries the business filter.
    describe('findAll business filter', () => {
        let otherBusiness: Business;
        let otherBusinessItem: InventoryItem;

        beforeAll(async () => {
            otherBusiness = await seedBusiness(
                businessRepo,
                P,
                'cache-other-business',
            );
            otherBusinessItem = await itemRepo.save(
                itemRepo.create({
                    name: `${P}-cache-other-business-item`,
                    businessId: otherBusiness.id,
                }),
            );
        });

        afterAll(async () => {
            await itemRepo.delete(otherBusinessItem.id);
            await businessRepo.delete(otherBusiness.id);
        });

        const findAllFor = (businessId?: number) =>
            controller.findAll(
                undefined,
                0,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                businessId,
            );

        it('cached results differ by business filter', async () => {
            const first = await findAllFor(business.id);
            const second = await findAllFor(otherBusiness.id);
            // Both calls again: now served from cache, still per business.
            const firstCached = await findAllFor(business.id);
            const secondCached = await findAllFor(otherBusiness.id);

            for (const result of [first, firstCached]) {
                const ids = result.items.map((row) => row.id);
                expect(ids).toEqual(
                    expect.arrayContaining(items.map((row) => row.id)),
                );
                expect(ids).not.toContain(otherBusinessItem.id);
            }
            for (const result of [second, secondCached]) {
                expect(result.items.map((row) => row.id)).toEqual([
                    otherBusinessItem.id,
                ]);
            }
        });
    });
});
