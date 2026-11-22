import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemSizeService } from './inventory-item-size.service';

const P = `t${Date.now()}`;

describe('Inventory Item Size Service', () => {
    let testingUtil: InventoryItemTestingUtil;
    let sizeService: InventoryItemSizeService;

    let packageRepo: Repository<InventoryItemPackage>;
    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;
    let categoryRepo: Repository<InventoryItemCategory>;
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
        sizeService = module.get<InventoryItemSizeService>(
            InventoryItemSizeService,
        );

        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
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

    it('should find seeded size in findAll results', async () => {
        const result = await sizeService.findAll({ limit: 100 });
        const found = result.items.find((s) => s.id === sizes[0].id);
        expect(found).toBeDefined();
    });

    it('should find one size with relations', async () => {
        const result = await sizeService.findOne(sizes[0].id, [
            'inventoryItem',
            'package',
        ]);
        expect(result.id).toBe(sizes[0].id);
        expect(result.inventoryItem).toBeDefined();
        expect(result.package).toBeDefined();
        expect(typeof result.unit).toBe('string');
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(sizeService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
