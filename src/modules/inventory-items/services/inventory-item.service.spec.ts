import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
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
import { inventoryItemToDto } from '../utils/entity-transformers/inventory-item.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemService } from './inventory-item.service';

class TestableInventoryItemService extends InventoryItemService {
    async createEntityForTest(
        dto: InventoryItemDto,
        manager: EntityManager,
    ): Promise<InventoryItem> {
        return this.createEntity(dto, manager);
    }
    async updateEntityForTest(
        dto: InventoryItemDto,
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

    /** The stored item with every relation its full DTO needs. */
    const loadItem = (id: number) =>
        itemRepo.findOneOrFail({
            where: { id },
            relations: ['sizes', 'sizes.package', 'category', 'vendor'],
        });

    /** The stored item as its full DTO (current version), with `merge` applied. */
    const fullDto = async (id: number, merge: Partial<InventoryItemDto> = {}) =>
        inventoryItemToDto(await loadItem(id), merge);

    describe('item lifecycle (sizes are a full set)', () => {
        let item: InventoryItem;
        /** Size ids as created, in the create request's order. */
        let createdIds: number[];

        it('creates the item with its sizes at version 1, returned in incoming order', async () => {
            item = await itemService.create(
                plainToInstance(InventoryItemDto, {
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
                    // ignored on create
                    version: 7,
                }),
            );
            expect(item.id).toBeDefined();
            expect(item.version).toBe(1);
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
            expect((await loadItem(item.id)).version).toBe(1);
        });

        it('updates kept sizes by id, creates new rows and deletes the sizes left out', async () => {
            const [first, second, third] = createdIds;
            const updated = await itemService.update(
                item.id,
                await fullDto(item.id, {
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
                }),
            );
            // a sizes-only change bumps the root's version
            expect(updated.version).toBe(2);

            const stored = await sizesOf(item.id);
            expect(stored).toHaveLength(3);
            expect(stored.find((s) => s.id === third)).toBeUndefined();
            expect(await sizeRepo.findOne({ where: { id: third } })).toBeNull();

            const changed = stored.find((s) => s.id === second);
            expect(changed?.package.id).toBe(packages[3].id);
            expect(changed?.unit).toBe('kg');
            expect(changed?.measureAmount).toBe(2);
            expect(Number(changed?.cost)).toBe(7.25);

            const unchanged = stored.find((s) => s.id === first);
            expect(unchanged?.measureAmount).toBe(3);

            const added = stored.find((s) => s.id !== first && s.id !== second);
            expect(added?.unit).toBe('ea');
            expect(added?.measureAmount).toBe(12);
        });

        it('applies every top-level field, clearing nullable ones on `null`, and bumps the version', async () => {
            const dto = await fullDto(item.id, {
                name: `${P}-lifecycle-item-renamed`,
                categoryId: null,
                vendorId: vendors[1].id,
            });
            expect(dto.version).toBe(2);
            const updated = await itemService.update(item.id, dto);
            expect(updated.version).toBe(3);

            const reloaded = await loadItem(item.id);
            expect(reloaded.name).toBe(`${P}-lifecycle-item-renamed`);
            expect(reloaded.category).toBeNull();
            expect(reloaded.vendor?.id).toBe(vendors[1].id);
            expect(reloaded.sizes).toHaveLength(3);
        });

        it('an echo update bumps the version too', async () => {
            const before = await sizesOf(item.id);
            const updated = await itemService.update(
                item.id,
                await fullDto(item.id),
            );
            expect(updated.version).toBe(4);
            expect(await sizesOf(item.id)).toEqual(before);
        });

        it('a stale version is VERSION_CONFLICT and leaves the row and its sizes untouched', async () => {
            const stale = await fullDto(item.id, {
                name: `${P}-lifecycle-item-stale`,
                vendorId: null,
                sizes: [],
                version: 3,
            });
            const beforeItem = await loadItem(item.id);
            const beforeSizes = await sizesOf(item.id);

            await expect(itemService.update(item.id, stale)).rejects.toThrow(
                VersionConflictException,
            );

            const after = await loadItem(item.id);
            expect(after.version).toBe(beforeItem.version);
            expect(after.name).toBe(beforeItem.name);
            expect(after.vendor?.id).toBe(beforeItem.vendor?.id);
            expect(await sizesOf(item.id)).toEqual(beforeSizes);
        });

        it('keeps the incoming order on the entity it updates', async () => {
            const loaded = await loadItem(item.id);
            const reversed = [...inventoryItemToDto(loaded).sizes].reverse();
            await dataSource.transaction(async (manager) => {
                await itemService.updateEntityForTest(
                    inventoryItemToDto(loaded, { sizes: reversed }),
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
            await itemService.update(
                item.id,
                await fullDto(item.id, { sizes: [] }),
            );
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
            plainToInstance(InventoryItemDto, {
                name: `${P}-item-via-service`,
                categoryId: null,
                vendorId: null,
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

    // The one test of ServiceBase's generic business filter (findAll's
    // options.businessId); other services don't repeat it.
    describe('business filter', () => {
        let otherBusiness: Business;
        let otherBusinessItem: InventoryItem;

        beforeAll(async () => {
            otherBusiness = await seedBusiness(
                businessRepo,
                P,
                'filter-other-business',
            );
            otherBusinessItem = await itemRepo.save(
                itemRepo.create({
                    name: `${P}-other-business-item`,
                    businessId: otherBusiness.id,
                }),
            );
        });

        afterAll(async () => {
            await itemRepo.delete(otherBusinessItem.id);
            await businessRepo.delete(otherBusiness.id);
        });

        it('includes a row under its own business', async () => {
            const result = await itemService.findAll({
                businessId: business.id,
                limit: 0,
            });
            const ids = result.items.map((i) => i.id);
            expect(ids).toEqual(expect.arrayContaining(items.map((i) => i.id)));
            expect(ids).not.toContain(otherBusinessItem.id);
        });

        it('excludes a row under the other business', async () => {
            const result = await itemService.findAll({
                businessId: otherBusiness.id,
                limit: 0,
            });
            expect(result.items.map((i) => i.id)).toEqual([
                otherBusinessItem.id,
            ]);
        });

        it('omitted means every business', async () => {
            const result = await itemService.findAll({ limit: 0 });
            expect(result.items.map((i) => i.id)).toEqual(
                expect.arrayContaining([items[0].id, otherBusinessItem.id]),
            );
        });

        it('findOne by id ignores business', async () => {
            const found = await itemService.findOne(otherBusinessItem.id);
            expect(found.businessId).toBe(otherBusiness.id);
        });
    });
});
