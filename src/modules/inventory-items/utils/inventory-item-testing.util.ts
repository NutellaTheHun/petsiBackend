import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppUnit, UNITS } from '../../../common/units';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { Business } from '../../businesses/entities/business.entity';
import { ensureBusiness } from '../../businesses/utils/business-test.util';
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

        @InjectRepository(InventoryItemPackage)
        private readonly packageRepo: Repository<InventoryItemPackage>,

        @InjectRepository(InventoryItemCategory)
        private readonly categoryRepo: Repository<InventoryItemCategory>,

        @InjectRepository(InventoryItemSize)
        private readonly sizeRepo: Repository<InventoryItemSize>,

        @InjectRepository(InventoryItem)
        private readonly itemRepo: Repository<InventoryItem>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
    ) {}

    /**
     * Items, vendors, packages and categories belong to a business (sizes take their item's). Fixture helpers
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
     * Dependencies: None
     * @returns 3 vendors, VendorA, B, and C
     */
    public async getTestInventoryItemVendorEntities(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<InventoryItemVendor[]> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        return this.vendorNames.map((name) =>
            this.vendorRepo.create({ name, businessId: resolvedBusinessId }),
        );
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
        return this.packageNames.map((name) =>
            this.packageRepo.create({ name, businessId: resolvedBusinessId }),
        );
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
        return this.categoryNames.map((name) =>
            this.categoryRepo.create({ name, businessId: resolvedBusinessId }),
        );
    }

    /**
     * Dependencies: InventoryItemCategory, InventoryItemVendor
     * @returns 9 Inventory Items
     */
    public async getTestInventoryItemEntities(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<InventoryItem[]> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        await this.initInventoryItemVendorTestDatabase(
            testContext,
            resolvedBusinessId,
        );
        await this.initInventoryItemCategoryTestDatabase(
            testContext,
            resolvedBusinessId,
        );

        const groups: [string[], string][] = [
            [this.foodItemNames, CONSTANT.FOOD_CAT],
            [this.dryItemNames, CONSTANT.DRYGOOD_CAT],
            [this.otherItemNames, CONSTANT.OTHER_CAT],
        ];
        const results: InventoryItem[] = [];
        for (const [names, categoryName] of groups) {
            for (let i = 0; i < names.length; i++) {
                results.push(
                    this.itemRepo.create({
                        name: names[i],
                        businessId: resolvedBusinessId,
                        category: await this.categoryRepo.findOneByOrFail({
                            name: categoryName,
                            businessId: resolvedBusinessId,
                        }),
                        vendor: await this.vendorRepo.findOneByOrFail({
                            name: this.vendorNames[i % this.vendorNames.length],
                            businessId: resolvedBusinessId,
                        }),
                    }),
                );
            }
        }
        return results;
    }

    /**
     * Dependencies: InventoryItem, InventoryItemPackage
     * @returns 2 sizes for each inventory item (9 items)
     */
    public async getTestInventoryItemSizeEntities(
        testContext: DatabaseTestContext,
        businessId?: number,
    ): Promise<InventoryItemSize[]> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        await this.initInventoryItemTestDatabase(
            testContext,
            resolvedBusinessId,
        );
        await this.initInventoryItemPackageTestDatabase(
            testContext,
            resolvedBusinessId,
        );

        const results: InventoryItemSize[] = [];
        let unitIdx = 0;
        let pkgIdx = 0;
        let costVal = 0;
        for (const itemName of this.itemNames) {
            for (let s = 0; s < 2; s++) {
                const cost = costVal++;
                results.push(
                    this.sizeRepo.create({
                        inventoryItem: await this.itemRepo.findOneByOrFail({
                            name: itemName,
                            businessId: resolvedBusinessId,
                        }),
                        unit: this.unitValues[
                            unitIdx++ % this.unitValues.length
                        ],
                        package: await this.packageRepo.findOneByOrFail({
                            name: this.packageNames[
                                pkgIdx++ % this.packageNames.length
                            ],
                            businessId: resolvedBusinessId,
                        }),
                        cost: cost ? String(cost) : null,
                        measureAmount: 1,
                    }),
                );
            }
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
        businessId?: number,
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
            businessId,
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
        businessId?: number,
    ): Promise<void> {
        if (this.initSize) {
            return;
        }
        this.initSize = true;

        testContext.addCleanupFunction(() =>
            this.cleanupInventoryItemSizeTestDatabase(),
        );

        await this.sizeRepo.insert(
            await this.getTestInventoryItemSizeEntities(
                testContext,
                businessId,
            ),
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
            vendors.push(
                await this.vendorRepo.save(
                    this.vendorRepo.create({
                        name: P ? `${P}-${name}` : name,
                        businessId: resolvedBusinessId,
                    }),
                ),
            );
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
            packages.push(
                await this.packageRepo.save(
                    this.packageRepo.create({
                        name: P ? `${P}-${name}` : name,
                        businessId: resolvedBusinessId,
                    }),
                ),
            );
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
            categories.push(
                await this.categoryRepo.save(
                    this.categoryRepo.create({
                        name: P ? `${P}-${name}` : name,
                        businessId: resolvedBusinessId,
                    }),
                ),
            );
        }
        return { categories };
    }

    /**
     * categoryNames order: [OTHER_CAT, DRYGOOD_CAT, DAIRY_CAT, FOOD_CAT]
     * items order: [foodA, foodB, foodC, dryA, dryB, dryC, otherA, otherB, otherC]
     */
    public async seedItems(
        P: string = '',
        businessId?: number,
    ): Promise<{
        categories: InventoryItemCategory[];
        vendors: InventoryItemVendor[];
        items: InventoryItem[];
    }> {
        const resolvedBusinessId =
            businessId ?? (await this.getDefaultBusinessId());
        const { categories } = await this.seedCategories(P, resolvedBusinessId);
        const { vendors } = await this.seedVendors(P, resolvedBusinessId);

        const otherCat = categories[0];
        const dryGoodCat = categories[1];
        const foodCat = categories[3];

        const groups: [string[], InventoryItemCategory][] = [
            [this.foodItemNames, foodCat],
            [this.dryItemNames, dryGoodCat],
            [this.otherItemNames, otherCat],
        ];
        const items: InventoryItem[] = [];
        for (const [names, category] of groups) {
            for (let i = 0; i < names.length; i++) {
                items.push(
                    await this.itemRepo.save(
                        this.itemRepo.create({
                            name: P ? `${P}-${names[i]}` : names[i],
                            businessId: resolvedBusinessId,
                            category,
                            vendor: vendors[i % vendors.length],
                        }),
                    ),
                );
            }
        }

        return { categories, vendors, items };
    }

    /**
     * 2 sizes per item (18 total for 9 items).
     * sizes[0] and sizes[1] share the same inventoryItem (items[0]).
     */
    public async seedSizes(
        P: string = '',
        businessId?: number,
    ): Promise<{
        categories: InventoryItemCategory[];
        vendors: InventoryItemVendor[];
        packages: InventoryItemPackage[];
        items: InventoryItem[];
        sizes: InventoryItemSize[];
    }> {
        const { categories, vendors, items } = await this.seedItems(
            P,
            businessId,
        );
        const { packages } = await this.seedPackages(P, businessId);

        const sizes: InventoryItemSize[] = [];
        let unitIdx = 0;
        let pkgIdx = 0;
        let costVal = 0;

        for (const item of items) {
            for (let s = 0; s < 2; s++) {
                const cost = costVal++;
                sizes.push(
                    await this.sizeRepo.save(
                        this.sizeRepo.create({
                            inventoryItem: item,
                            unit: this.unitValues[
                                unitIdx++ % this.unitValues.length
                            ],
                            package: packages[pkgIdx++ % packages.length],
                            cost: cost ? String(cost) : null,
                            measureAmount: 1,
                        }),
                    ),
                );
            }
        }

        return { categories, vendors, packages, items, sizes };
    }
}
