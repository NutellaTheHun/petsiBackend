import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { InventoryItemCategory } from '../../inventory-items/entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItemSize } from '../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../../inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaItemService } from './inventory-area-item.service';

const P = `t${Date.now()}`;

/**
 * Read-only: count items are written through their count (see
 * inventory-area-count.service.spec.ts), so rows here are seeded directly.
 */
describe('Inventory area item service', () => {
    let testingUtil: InventoryAreaTestUtil;
    let areaItemService: InventoryAreaItemService;
    let testCtx: DatabaseTestContext;

    let areaRepo: Repository<InventoryArea>;
    let countRepo: Repository<InventoryAreaCount>;
    let areaItemRepo: Repository<InventoryAreaItem>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let packageRepo: Repository<InventoryItemPackage>;
    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;

    let areas: InventoryArea[];
    let counts: InventoryAreaCount[];
    let categories: InventoryItemCategory[];
    let vendors: InventoryItemVendor[];
    let packages: InventoryItemPackage[];
    let items: InventoryItem[];
    let sizes: InventoryItemSize[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);
        areaItemService = module.get(InventoryAreaItemService);

        areaRepo = module.get(getRepositoryToken(InventoryArea));
        countRepo = module.get(getRepositoryToken(InventoryAreaCount));
        areaItemRepo = module.get(getRepositoryToken(InventoryAreaItem));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        ({ areas, counts } = await testingUtil.seedCounts(P));
        ({ categories, vendors, packages, items, sizes } =
            await testingUtil.seedInventoryItems(P));
    });

    afterAll(async () => {
        await countRepo.delete(counts.map((c) => c.id));
        await sizeRepo.delete(sizes.map((s) => s.id));
        await itemRepo.delete(items.map((i) => i.id));
        await packageRepo.delete(packages.map((p) => p.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await vendorRepo.delete(vendors.map((v) => v.id));
        await areaRepo.delete(areas.map((a) => a.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** Seeds one count item under `count`, cleaned up after the test. */
    const seedAreaItem = async (
        count: InventoryAreaCount,
        item: InventoryItem,
        size: InventoryItemSize,
    ): Promise<InventoryAreaItem> => {
        const created = await areaItemRepo.save({
            parentInventoryCount: { id: count.id },
            countedInventoryItem: { id: item.id },
            countedItemSize: { id: size.id },
            amount: 1,
        } as InventoryAreaItem);
        testCtx.addCleanupFunction(async () => {
            await areaItemRepo.delete(created.id);
        });
        return created;
    };

    it('should find seeded area item in findAll search results', async () => {
        const created = await seedAreaItem(counts[1], items[3], sizes[6]);

        const result = await areaItemService.findAll({
            search: items[3].name,
            limit: 100,
        });
        const found = result.items.find((i) => i.id === created.id);
        expect(found).toBeDefined();
    });

    it('should find seeded area items filtered by inventoryAreaCount', async () => {
        const created = await seedAreaItem(counts[1], items[0], sizes[0]);

        const result = await areaItemService.findAll({
            filters: [`inventoryAreaCount=${counts[1].id}`],
            limit: 100,
        });
        const found = result.items.find((i) => i.id === created.id);
        expect(found).toBeDefined();
        expect(
            result.items.every(
                (i) =>
                    i.parentInventoryCount?.id === counts[1].id ||
                    !i.parentInventoryCount,
            ),
        ).toBe(true);
    });

    it('should find one area item with relations', async () => {
        const created = await seedAreaItem(counts[0], items[0], sizes[0]);

        const result = await areaItemService.findOne(created.id, [
            'countedInventoryItem',
            'countedItemSize',
        ]);
        expect(result.id).toBe(created.id);
        expect(result.countedInventoryItem?.id).toBe(items[0].id);
        expect(result.countedItemSize?.id).toBe(sizes[0].id);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(areaItemService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
