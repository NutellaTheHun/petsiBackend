import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { AppUnit, UNITS } from '../../../common/units';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { InventoryItemCategoryBuilder } from '../builders/inventory-item-category.builder';
import { InventoryItemPackageBuilder } from '../builders/inventory-item-package.builder';
import { InventoryItemSizeBuilder } from '../builders/inventory-item-size.builder';
import { InventoryItemVendorBuilder } from '../builders/inventory-item-vendor.builder';
import { InventoryItemBuilder } from '../builders/inventory-item.builder';
import { NestedCreateInventoryItemSizeDto } from '../dto/inventory-item-size/nested-create-inventory-item-size.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { Business } from '../../businesses/entities/business.entity';
import { ensureBusiness } from '../../businesses/utils/business-test.util';
import { Tenant } from '../../tenants/entities/tenant.entity';
import * as CONSTANT from './constants';

@Injectable()
export class InventoryItemTestingUtil {
    private readonly vendorNames: string[] = CONSTANT.getInventoryVendorNames();

    private readonly categoryNames: string[] = [
        CONSTANT.OTHER_CAT,
        CONSTANT.DRYGOOD_CAT,
        CONSTANT.DAIRY_CAT,
        CONSTANT.FOOD_CAT,
    ];

    private readonly packageNames: string[] =
        CONSTANT.getInventoryPackageNames();

    private readonly itemNames: string[] = CONSTANT.getInventoryItemNames();

    private readonly foodItemNames: string[] =
        CONSTANT.getInventoryFoodItemNames();
    private readonly dryItemNames: string[] =
        CONSTANT.getInventoryDryItemNames();
    private readonly otherItemNames: string[] =
        CONSTANT.getInventoryOtherItemNames();

    private readonly unitValues: AppUnit[] = Object.values(UNITS);

    private initCategory = false;
    private initPackage = false;
    private initSize = false;
    private initVendor = false;
    private initItem = false;

    constructor(
        @InjectRepository(InventoryItemVendor)
        private readonly vendorRepo: Repository<InventoryItemVendor>,
        private readonly vendorBuilder: InventoryItemVendorBuilder,

        @InjectRepository(InventoryItemPackage)
        private readonly packageRepo: Repository<InventoryItemPackage>,
        private readonly packageBuilder: InventoryItemPackageBuilder,

        @InjectRepository(InventoryItemCategory)
        private readonly categoryRepo: Repository<InventoryItemCategory>,
        private readonly categoryBuilder: InventoryItemCategoryBuilder,

        @InjectRepository(InventoryItemSize)
        private readonly sizeRepo: Repository<InventoryItemSize>,
        private readonly sizeBuilder: InventoryItemSizeBuilder,

        @InjectRepository(InventoryItem)
        private readonly itemRepo: Repository<InventoryItem>,
        private readonly itemBuilder: InventoryItemBuilder,

        @InjectRepository(Tenant)
        private readonly tenantRepo: Repository<Tenant>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
    ) {}

    /**
     * Vendors, packages and categories belong to a business. Fixture helpers
     * that aren't about business partitioning default to one shared fixture
     * business (fixed name, reused across runs, never deleted). Specs that
     * test partitioning seed their own business with `seedBusiness` and pass
     * its id.
     */
    private static readonly DEFAULT_BUSINESS_NAME =
        'Inventory Item Testing Util Fixture Business';
    private defaultBusinessId?: number;
    public async getDefaultBusinessId(): Promise<number> {
        if (this.defaultBusinessId === undefined) {
            this.defaultBusinessId = (
                await ensureBusiness(
                    this.businessRepo,
                    InventoryItemTestingUtil.DEFAULT_BUSINESS_NAME,
                )
            ).id;
        }
        return this.defaultBusinessId;
    }

    /**
     * `tenantId` is a required NOT NULL column on inventory items and sizes. None of the fixture helpers below care about tenant
     * scoping themselves — they only need a valid tenantId to satisfy the
     * column — so this lazily provisions (or reuses, by fixed subdomain,
     * across the whole test run) one shared fixture Tenant rather than
     * requiring every seed method's callers to plumb a tenantId through.
     * Tests that actually exercise tenant scoping (this module's own
     * `*.service.spec.ts` files) seed and pass their own explicit tenantId.
     */
    private static readonly DEFAULT_TENANT_SUBDOMAIN =
        'inventory-item-testing-util-fixture-tenant';
    private defaultTenantId?: number;
    public async getDefaultTenantId(): Promise<number> {
        if (this.defaultTenantId === undefined) {
            const existing = await this.tenantRepo.findOne({
                where: {
                    subdomain:
                        InventoryItemTestingUtil.DEFAULT_TENANT_SUBDOMAIN,
                },
            });
            const tenant =
                existing ??
                (await this.tenantRepo.save({
                    name: 'Inventory Item Testing Util Fixture Tenant',
                    subdomain:
                        InventoryItemTestingUtil.DEFAULT_TENANT_SUBDOMAIN,
                }));
            this.defaultTenantId = tenant.id;
        }
        return this.defaultTenantId;
    }

    /**
     * Dependencies: None
     * @returns 3 vendors, VendorA, B, and C
     */
    public async getTestInventoryItemVendorEntities(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<InventoryItemVendor[]> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const results: InventoryItemVendor[] = [];
        for (const name of this.vendorNames) {
            const entity = await this.vendorBuilder.reset().name(name).build();
            entity.businessId = resolvedBusinessId;
            results.push(entity);
        }
        return results;
    }

    /**
     * Dependencies: None
     * @returns 6 package types: bag, package, box, other, container, can
     */
    public async getTestInventoryItemPackageEntities(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<InventoryItemPackage[]> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const results: InventoryItemPackage[] = [];
        for (const name of this.packageNames) {
            const entity = await this.packageBuilder.reset().name(name).build();
            entity.businessId = resolvedBusinessId;
            results.push(entity);
        }
        return results;
    }

    /**
     * Dependencies: None
     * @returns 4 Categories, FOOD, OTHER, DRYGOOD, DAIRY
     */
    public async getTestInventoryItemCategoryEntities(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<InventoryItemCategory[]> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const results: InventoryItemCategory[] = [];
        for (const name of this.categoryNames) {
            const entity = await this.categoryBuilder
                .reset()
                .categoryName(name)
                .build();
            entity.businessId = resolvedBusinessId;
            results.push(entity);
        }
        return results;
    }

    /**
     * Dependencies: InventoryItemCategory, InventoryItemVendor
     * @returns 9 Inventory Items
     */
    public async getTestInventoryItemEntities(
        testContext: DatabaseTestContext,
        tenantId?: number,
    ): Promise<InventoryItem[]> {
        const resolvedTenantId = tenantId ?? (await this.getDefaultTenantId());
        await this.initInventoryItemVendorTestDatabase(testContext);
        await this.initInventoryItemCategoryTestDatabase(testContext);

        const results: InventoryItem[] = [];
        for (let i = 0; i < this.foodItemNames.length; i++) {
            const entity = await this.itemBuilder
                .reset()
                .name(this.foodItemNames[i])
                .categoryByName(CONSTANT.FOOD_CAT)
                .vendorByName(this.vendorNames[i % this.vendorNames.length])
                .build();
            entity.tenantId = resolvedTenantId;
            results.push(entity);
        }
        for (let i = 0; i < this.dryItemNames.length; i++) {
            const entity = await this.itemBuilder
                .reset()
                .name(this.dryItemNames[i])
                .categoryByName(CONSTANT.DRYGOOD_CAT)
                .vendorByName(this.vendorNames[i % this.vendorNames.length])
                .build();
            entity.tenantId = resolvedTenantId;
            results.push(entity);
        }
        for (let i = 0; i < this.otherItemNames.length; i++) {
            const entity = await this.itemBuilder
                .reset()
                .name(this.otherItemNames[i])
                .categoryByName(CONSTANT.OTHER_CAT)
                .vendorByName(this.vendorNames[i % this.vendorNames.length])
                .build();
            entity.tenantId = resolvedTenantId;
            results.push(entity);
        }
        return results;
    }

    /**
     * Dependencies: InventoryItem, InventoryItemPackage
     * @returns 2 sizes for each inventory item (9 items)
     */
    public async getTestInventoryItemSizeEntities(
        testContext: DatabaseTestContext,
        tenantId?: number,
    ): Promise<InventoryItemSize[]> {
        const resolvedTenantId = tenantId ?? (await this.getDefaultTenantId());
        await this.initInventoryItemTestDatabase(testContext, resolvedTenantId);
        await this.initInventoryItemPackageTestDatabase(testContext);

        const results: InventoryItemSize[] = [];
        let unitIdx = 0;
        let pkgIdx = 0;
        let costVal = 0;
        for (let i = 0; i < this.itemNames.length; i++) {
            const first = await this.sizeBuilder
                .reset()
                .inventoryItemByName(this.itemNames[i])
                .unit(this.unitValues[unitIdx++ % this.unitValues.length])
                .packageByName(
                    this.packageNames[pkgIdx++ % this.packageNames.length],
                )
                .costByValue(costVal++)
                .measureAmount(1)
                .build();
            first.tenantId = resolvedTenantId;
            results.push(first);

            const second = await this.sizeBuilder
                .reset()
                .inventoryItemByName(this.itemNames[i])
                .unit(this.unitValues[unitIdx++ % this.unitValues.length])
                .packageByName(
                    this.packageNames[pkgIdx++ % this.packageNames.length],
                )
                .costByValue(costVal++)
                .measureAmount(1)
                .build();
            second.tenantId = resolvedTenantId;
            results.push(second);
        }
        return results;
    }

    public async initInventoryItemVendorTestDatabase(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<void> {
        if (this.initVendor) {
            return;
        }
        this.initVendor = true;

        testContext.addCleanupFunction(() =>
            this.cleanupInventoryItemVendorTestDatabase(),
        );

        const vendors = await this.getTestInventoryItemVendorEntities(
            testContext,
            businessId,
        );
        for (const vendor of vendors) {
            if (
                await this.vendorRepo.findOne({ where: { name: vendor.name } })
            ) {
                continue;
            }
            await this.vendorRepo.save(vendor);
        }
    }

    public async initInventoryItemPackageTestDatabase(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<void> {
        if (this.initPackage) {
            return;
        }
        this.initPackage = true;

        testContext.addCleanupFunction(() =>
            this.cleanupInventoryItemPackageTestDatabase(),
        );

        const packages = await this.getTestInventoryItemPackageEntities(
            testContext,
            businessId,
        );
        for (const pkg of packages) {
            if (await this.packageRepo.findOne({ where: { name: pkg.name } })) {
                continue;
            }
            await this.packageRepo.save(pkg);
        }
    }

    public async initInventoryItemCategoryTestDatabase(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<void> {
        if (this.initCategory) {
            return;
        }
        this.initCategory = true;

        testContext.addCleanupFunction(() =>
            this.cleanupInventoryItemCategoryTestDatabase(),
        );

        const categories = await this.getTestInventoryItemCategoryEntities(
            testContext,
            businessId,
        );
        for (const category of categories) {
            if (
                await this.categoryRepo.findOne({
                    where: { name: category.name },
                })
            ) {
                continue;
            }
            await this.categoryRepo.save(category);
        }
    }

    public async initInventoryItemTestDatabase(
        testContext: DatabaseTestContext,
        tenantId?: number,
    ): Promise<void> {
        if (this.initItem) {
            return;
        }

        this.initItem = true;

        testContext.addCleanupFunction(() =>
            this.cleanupInventoryItemTestDatabase(),
        );
        const items = await this.getTestInventoryItemEntities(
            testContext,
            tenantId,
        );
        for (const item of items) {
            if (await this.itemRepo.findOne({ where: { name: item.name } })) {
                continue;
            }
            await this.itemRepo.save(item);
        }
    }

    public async initInventoryItemSizeTestDatabase(
        testContext: DatabaseTestContext,
        tenantId?: number,
    ): Promise<void> {
        if (this.initSize) {
            return;
        }
        this.initSize = true;

        testContext.addCleanupFunction(() =>
            this.cleanupInventoryItemSizeTestDatabase(),
        );

        await this.sizeRepo.insert(
            await this.getTestInventoryItemSizeEntities(testContext, tenantId),
        );
    }

    public async cleanupInventoryItemVendorTestDatabase(): Promise<void> {
        this.initVendor = false;
        await this.vendorRepo.deleteAll();
    }

    public async cleanupInventoryItemPackageTestDatabase(): Promise<void> {
        this.initPackage = false;
        await this.packageRepo.deleteAll();
    }

    public async cleanupInventoryItemCategoryTestDatabase(): Promise<void> {
        this.initCategory = false;
        await this.categoryRepo.deleteAll();
    }

    public async cleanupInventoryItemSizeTestDatabase(): Promise<void> {
        this.initSize = false;
        await this.sizeRepo.deleteAll();
    }

    public async cleanupInventoryItemTestDatabase(): Promise<void> {
        this.initItem = false;
        await this.itemRepo.deleteAll();
    }

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.

    public async seedVendors(
        P: string = '',
        businessId?: number,
    ): Promise<{ vendors: InventoryItemVendor[] }> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const vendors: InventoryItemVendor[] = [];
        for (const name of this.vendorNames) {
            const entityName = P ? `${P}-${name}` : name;
            const entity = await this.vendorBuilder
                .reset()
                .name(entityName)
                .build();
            entity.businessId = resolvedBusinessId;
            vendors.push(await this.vendorRepo.save(entity));
        }
        return { vendors };
    }

    public async seedPackages(
        P: string = '',
        businessId?: number,
    ): Promise<{ packages: InventoryItemPackage[] }> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const packages: InventoryItemPackage[] = [];
        for (const name of this.packageNames) {
            const entityName = P ? `${P}-${name}` : name;
            const entity = await this.packageBuilder
                .reset()
                .name(entityName)
                .build();
            entity.businessId = resolvedBusinessId;
            packages.push(await this.packageRepo.save(entity));
        }
        return { packages };
    }

    public async seedCategories(
        P: string = '',
        businessId?: number,
    ): Promise<{ categories: InventoryItemCategory[] }> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const categories: InventoryItemCategory[] = [];
        for (const name of this.categoryNames) {
            const entityName = P ? `${P}-${name}` : name;
            const entity = await this.categoryBuilder
                .reset()
                .categoryName(entityName)
                .build();
            entity.businessId = resolvedBusinessId;
            categories.push(await this.categoryRepo.save(entity));
        }
        return { categories };
    }

    /**
     * categoryNames order: [OTHER_CAT, DRYGOOD_CAT, DAIRY_CAT, FOOD_CAT]
     * items order: [foodA, foodB, foodC, dryA, dryB, dryC, otherA, otherB, otherC]
     */
    public async seedItems(
        P: string = '',
        tenantId?: number,
        businessId?: number,
    ): Promise<{
        categories: InventoryItemCategory[];
        vendors: InventoryItemVendor[];
        items: InventoryItem[];
    }> {
        const resolvedTenantId = tenantId ?? (await this.getDefaultTenantId());
        const { categories } = await this.seedCategories(P, businessId);
        const { vendors } = await this.seedVendors(P, businessId);

        const otherCat = categories[0];
        const dryGoodCat = categories[1];
        const foodCat = categories[3];

        const items: InventoryItem[] = [];
        for (let i = 0; i < this.foodItemNames.length; i++) {
            const name = P
                ? `${P}-${this.foodItemNames[i]}`
                : this.foodItemNames[i];
            const entity = await this.itemBuilder
                .reset()
                .name(name)
                .categoryById(foodCat.id)
                .vendorById(vendors[i % vendors.length].id)
                .build();
            entity.tenantId = resolvedTenantId;
            items.push(await this.itemRepo.save(entity));
        }
        for (let i = 0; i < this.dryItemNames.length; i++) {
            const name = P
                ? `${P}-${this.dryItemNames[i]}`
                : this.dryItemNames[i];
            const entity = await this.itemBuilder
                .reset()
                .name(name)
                .categoryById(dryGoodCat.id)
                .vendorById(vendors[i % vendors.length].id)
                .build();
            entity.tenantId = resolvedTenantId;
            items.push(await this.itemRepo.save(entity));
        }
        for (let i = 0; i < this.otherItemNames.length; i++) {
            const name = P
                ? `${P}-${this.otherItemNames[i]}`
                : this.otherItemNames[i];
            const entity = await this.itemBuilder
                .reset()
                .name(name)
                .categoryById(otherCat.id)
                .vendorById(vendors[i % vendors.length].id)
                .build();
            entity.tenantId = resolvedTenantId;
            items.push(await this.itemRepo.save(entity));
        }

        return { categories, vendors, items };
    }

    /**
     * 2 sizes per item (18 total for 9 items).
     * sizes[0] and sizes[1] share the same inventoryItem (items[0]).
     */
    public async seedSizes(
        P: string = '',
        tenantId?: number,
        businessId?: number,
    ): Promise<{
        categories: InventoryItemCategory[];
        vendors: InventoryItemVendor[];
        packages: InventoryItemPackage[];
        items: InventoryItem[];
        sizes: InventoryItemSize[];
    }> {
        const resolvedTenantId = tenantId ?? (await this.getDefaultTenantId());
        const { categories, vendors, items } = await this.seedItems(
            P,
            resolvedTenantId,
            businessId,
        );
        const { packages } = await this.seedPackages(P, businessId);

        const sizes: InventoryItemSize[] = [];
        let unitIdx = 0;
        let pkgIdx = 0;
        let costVal = 0;

        for (const item of items) {
            for (let s = 0; s < 2; s++) {
                const entity = await this.sizeBuilder
                    .reset()
                    .inventoryItemById(item.id)
                    .unit(this.unitValues[unitIdx++ % this.unitValues.length])
                    .packageById(packages[pkgIdx++ % packages.length].id)
                    .costByValue(costVal++)
                    .measureAmount(1)
                    .build();
                entity.tenantId = resolvedTenantId;
                sizes.push(await this.sizeRepo.save(entity));
            }
        }

        return { categories, vendors, packages, items, sizes };
    }

    /**
     * - Create's inventoryItemSize dtos for create method of an inventory item with an uneven distribution of properties.
     * - Distribution of units is normal
     * - Distribution of packages is not equal with the use of a second iterator
     * - Distribution of costs is not equal with the use of a second iterator
     */
    public createNestedInventoryItemSizeDtos(
        resultAmount: number,
        packageIds: number[],
        units: AppUnit[],
        costs: number[],
    ): NestedCreateInventoryItemSizeDto[] {
        const results: NestedCreateInventoryItemSizeDto[] = [];

        let packageIdx = 0;
        let costIdx = 0;
        let unitIdx = 0;

        let packageIter = 0;
        let costIter = 0;
        let createId = 1;

        for (let i = 0; i < resultAmount; i++) {
            results.push(
                plainToInstance(NestedCreateInventoryItemSizeDto, {
                    createId: `c${createId++}`,
                    unit: units[unitIdx++ % units.length],
                    packageId: packageIds[packageIdx++],
                    cost: costs[costIter++],
                    measureAmount: 1,
                }),
            );
            if (packageIdx === packageIds.length) {
                packageIter++;
                packageIdx = packageIter;
            }
            if (costIdx === costs.length) {
                costIter++;
                costIdx = costIter;
            }
        }
        return results;
    }
}
