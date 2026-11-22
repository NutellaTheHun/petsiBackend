import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { InventoryItemSizeRowDto } from '../dto/inventory-item-size/inventory-item-size-row.dto';
import { CreateInventoryItemDto } from '../dto/inventory-item/create-inventory-item.dto';
import { UpdateInventoryItemDto } from '../dto/inventory-item/update-inventory-item.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { inventoryItemToUpdateDto } from '../utils/entity-transformers/inventory-item.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemService } from './inventory-item.service';

class TestableInventoryItemService extends InventoryItemService {
    async createEntityForTest(
        dto: CreateInventoryItemDto,
        manager: EntityManager,
    ): Promise<InventoryItem> {
        return this.createEntity(dto, manager);
    }
    async updateEntityForTest(
        dto: UpdateInventoryItemDto,
        entity: InventoryItem,
        manager: EntityManager,
    ): Promise<void> {
        return this.updateEntity(dto, manager, entity);
    }
}

const P = `t${Date.now()}`;

describe('Inventory Item Service', () => {
    let testingUtil: InventoryItemTestingUtil;
    let itemService: TestableInventoryItemService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;

    let itemRepo: Repository<InventoryItem>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let packageRepo: Repository<InventoryItemPackage>;
    let sizeRepo: Repository<InventoryItemSize>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: InventoryItemCategory[];
    let vendors: InventoryItemVendor[];
    let packages: InventoryItemPackage[];
    let items: InventoryItem[];
    let sizes: InventoryItemSize[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule({
            inventoryItemServiceClass: TestableInventoryItemService,
        });
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        itemService =
            module.get<TestableInventoryItemService>(InventoryItemService);
        dataSource = module.get(DataSource);

        itemRepo = module.get(getRepositoryToken(InventoryItem));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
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

    /** An item's sizes, by id, with their packages. */
    const sizesOf = (itemId: number) =>
        sizeRepo.find({
            where: { inventoryItem: { id: itemId } },
            relations: ['package'],
            order: { id: 'ASC' },
        });

    const row = (fields: Record<string, unknown>) =>
        plainToInstance(InventoryItemSizeRowDto, { cost: null, ...fields });

    describe('item lifecycle (sizes are a full set)', () => {
        let item: InventoryItem;
        /** Size ids as created, in the create request's order. */
        let createdIds: number[];

        it('creates the item with its sizes, returned in incoming order', async () => {
            item = await itemService.create(
                plainToInstance(CreateInventoryItemDto, {
                    businessId: business.id,
                    name: `${P}-lifecycle-item`,
                    categoryId: categories[3].id,
                    vendorId: vendors[0].id,
                    sizes: [
                        row({
                            packageId: packages[2].id,
                            unit: 'oz',
                            measureAmount: 3,
                            cost: 1.5,
                        }),
                        row({
                            packageId: packages[0].id,
                            unit: 'lb',
                            measureAmount: 10,
                            cost: 5.99,
                        }),
                        row({
                            packageId: packages[1].id,
                            unit: 'g',
                            measureAmount: 500,
                        }),
                    ],
                }),
            );
            expect(item.id).toBeDefined();
            expect(item.sizes.map((s) => s.measureAmount)).toEqual([
                3, 10, 500,
            ]);
            createdIds = item.sizes.map((s) => s.id);

            const stored = await sizesOf(item.id);
            expect(stored.map((s) => s.id).sort()).toEqual(
                [...createdIds].sort(),
            );
            const noCost = stored.find((s) => s.id === createdIds[2]);
            expect(noCost?.cost).toBeNull();
        });

        it('updates kept sizes by id, creates new rows and deletes the sizes left out', async () => {
            const [first, second, third] = createdIds;
            await itemService.update(item.id, {
                name: item.name,
                sizes: [
                    row({
                        id: second,
                        packageId: packages[3].id,
                        unit: 'kg',
                        measureAmount: 2,
                        cost: 7.25,
                    }),
                    row({
                        packageId: packages[4].id,
                        unit: 'ea',
                        measureAmount: 12,
                        cost: 0.5,
                    }),
                    row({
                        id: first,
                        packageId: packages[2].id,
                        unit: 'oz',
                        measureAmount: 3,
                        cost: 1.5,
                    }),
                ],
            });

            const stored = await sizesOf(item.id);
            expect(stored).toHaveLength(3);
            expect(stored.find((s) => s.id === third)).toBeUndefined();
            expect(await sizeRepo.findOne({ where: { id: third } })).toBeNull();

            const updated = stored.find((s) => s.id === second);
            expect(updated?.package.id).toBe(packages[3].id);
            expect(updated?.unit).toBe('kg');
            expect(updated?.measureAmount).toBe(2);
            expect(Number(updated?.cost)).toBe(7.25);

            const unchanged = stored.find((s) => s.id === first);
            expect(unchanged?.measureAmount).toBe(3);

            const added = stored.find((s) => s.id !== first && s.id !== second);
            expect(added?.unit).toBe('ea');
            expect(added?.measureAmount).toBe(12);
        });

        it('leaves the sizes alone when the array is omitted', async () => {
            const before = await sizesOf(item.id);
            await itemService.update(item.id, {
                name: `${P}-lifecycle-item-renamed`,
            });
            const reloaded = await itemRepo.findOneOrFail({
                where: { id: item.id },
            });
            expect(reloaded.name).toBe(`${P}-lifecycle-item-renamed`);
            expect(await sizesOf(item.id)).toEqual(before);
        });

        it('keeps the incoming order on the entity it updates', async () => {
            const loaded = await itemRepo.findOneOrFail({
                where: { id: item.id },
                relations: ['sizes', 'sizes.package', 'category', 'vendor'],
            });
            const dto = inventoryItemToUpdateDto(loaded);
            const reversed = [...(dto.sizes ?? [])].reverse();
            await dataSource.transaction(async (manager) => {
                await itemService.updateEntityForTest(
                    inventoryItemToUpdateDto(loaded, { sizes: reversed }),
                    loaded,
                    manager,
                );
                await manager.save(loaded);
            });
            expect(loaded.sizes.map((s) => s.id)).toEqual(
                reversed.map((r) => r.id),
            );
            expect(await sizesOf(item.id)).toHaveLength(reversed.length);
        });

        it('deletes every size on `sizes: []`', async () => {
            await itemService.update(item.id, {
                name: `${P}-lifecycle-item-renamed`,
                sizes: [],
            });
            expect(await sizesOf(item.id)).toHaveLength(0);
            const reloaded = await itemRepo.findOne({
                where: { id: item.id },
            });
            expect(reloaded).not.toBeNull();
        });

        it('removes the item', async () => {
            await itemService.remove(item.id);
            await expect(itemService.findOne(item.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded food item in findAll search results', async () => {
        // P-prefixed food item names contain 'foodA', 'foodB', 'foodC'
        const result = await itemService.findAll({
            search: 'foodA',
            limit: 100,
        });
        const found = result.items.find((i) => i.id === items[0].id);
        expect(found).toBeDefined();
    });

    it('should find seeded items filtered by category', async () => {
        const foodCat = categories[3];
        const result = await itemService.findAll({
            filters: [`category=${foodCat.id}`],
            limit: 100,
        });
        const found = result.items.find((i) => i.id === items[0].id);
        expect(found).toBeDefined();
        expect(
            result.items.every(
                (i) => i.category?.id === foodCat.id || !i.category,
            ),
        ).toBe(true);
    });

    it('should find seeded items filtered by vendor', async () => {
        const vendor = vendors[0];
        const result = await itemService.findAll({
            filters: [`vendor=${vendor.id}`],
            limit: 100,
        });
        const found = result.items.find((i) => i.id === items[0].id);
        expect(found).toBeDefined();
    });

    it('should find seeded items filtered by category and vendor', async () => {
        const foodCat = categories[3];
        const vendor = vendors[0];
        const result = await itemService.findAll({
            filters: [`category=${foodCat.id}`, `vendor=${vendor.id}`],
            limit: 100,
        });
        const found = result.items.find((i) => i.id === items[0].id);
        expect(found).toBeDefined();
    });

    it('should find one item with relations', async () => {
        const result = await itemService.findOne(items[0].id, [
            'category',
            'vendor',
            'sizes',
        ]);
        expect(result.id).toBe(items[0].id);
        expect(result.category).toBeDefined();
        expect(result.vendor).toBeDefined();
        expect(Array.isArray(result.sizes)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(itemService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    it('create through the service stores the business from the DTO', async () => {
        const created = await itemService.create(
            plainToInstance(CreateInventoryItemDto, {
                name: `${P}-item-via-service`,
                businessId: business.id,
                sizes: [
                    row({
                        packageId: packages[0].id,
                        unit: 'lb',
                        measureAmount: 2,
                    }),
                ],
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await itemRepo.delete(created.id);
        });
        expect(created.businessId).toBe(business.id);
    });
});
