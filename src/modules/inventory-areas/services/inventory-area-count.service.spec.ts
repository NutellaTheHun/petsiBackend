import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { expectValidationErrorCode } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Business } from '../../businesses/entities/business.entity';
import { InventoryItemCategory } from '../../inventory-items/entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItemSize } from '../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../../inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { InventoryItemTestingUtil } from '../../inventory-items/utils/inventory-item-testing.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { InventoryAreaCountDto } from '../dto/inventory-area-count/inventory-area-count.dto';
import { InventoryAreaItemRowDto } from '../dto/inventory-area-item/inventory-area-item-row.dto';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { inventoryAreaCountToDto } from '../utils/entity-transformers/inventory-area-count.dto.transformer';
import { inventoryAreaItemToRowDto } from '../utils/entity-transformers/inventory-area-item.dto.transformer';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaCountService } from './inventory-area-count.service';

/** Exposes createEntity, to check its own location authorization directly. */
class TestableInventoryAreaCountService extends InventoryAreaCountService {
    async createEntityForTest(
        dto: InventoryAreaCountDto,
        manager: EntityManager,
    ) {
        return this.createEntity(dto, manager);
    }
}

const P = `t${Date.now()}`;

describe('Inventory area count service', () => {
    let testingUtil: InventoryAreaTestUtil;
    let locationTestUtil: LocationTestUtil;
    let countService: TestableInventoryAreaCountService;
    let dataSource: DataSource;
    let testCtx: DatabaseTestContext;

    let areaRepo: Repository<InventoryArea>;
    let countRepo: Repository<InventoryAreaCount>;
    let areaItemRepo: Repository<InventoryAreaItem>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let packageRepo: Repository<InventoryItemPackage>;
    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;
    let requestContext: TestRequestContextService;
    let location: Location;
    let otherLocation: Location;
    let areas: InventoryArea[];
    let categories: InventoryItemCategory[];
    let vendors: InventoryItemVendor[];
    let packages: InventoryItemPackage[];
    let items: InventoryItem[];
    let sizes: InventoryItemSize[];

    const setAdminContext = () =>
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });

    /** A row counting items[idx] in its first seeded size (sizes[idx * 2]). */
    const sizeIdRow = (idx: number, fields: Record<string, unknown> = {}) =>
        plainToInstance(InventoryAreaItemRowDto, {
            countedInventoryItemId: items[idx].id,
            countedItemSizeId: sizes[idx * 2].id,
            amount: 1,
            ...fields,
        });

    /** A row counting items[idx] in a new size (unique to this spec by default). */
    const newSizeRow = (idx: number, size: Record<string, unknown> = {}) =>
        plainToInstance(InventoryAreaItemRowDto, {
            countedInventoryItemId: items[idx].id,
            amount: 1,
            newItemSize: {
                packageId: packages[0].id,
                unit: 'oz',
                measureAmount: 7,
                cost: 1.25,
                ...size,
            },
        });

    const createSeededCount = async (
        areaId: number,
        rows: InventoryAreaItemRowDto[] = [],
    ): Promise<InventoryAreaCount> => {
        const count = await countService.create(
            plainToInstance(InventoryAreaCountDto, {
                locationId: location.id,
                inventoryAreaId: areaId,
                countedInventoryItems: rows,
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await countRepo.delete(count.id);
        });
        return count;
    };

    /** The stored count with what its full DTO needs loaded. */
    const loadCount = (id: number) =>
        countRepo.findOneOrFail({
            where: { id },
            relations: [
                'inventoryArea',
                'countedInventoryItems',
                'countedInventoryItems.countedInventoryItem',
                'countedInventoryItems.countedItemSize',
            ],
        });

    /** Updates the count with its stored full DTO (current version), with `merge` applied. */
    const update = async (
        count: Pick<InventoryAreaCount, 'id'>,
        merge: Partial<InventoryAreaCountDto> = {},
    ) =>
        countService.update(
            count.id,
            inventoryAreaCountToDto(await loadCount(count.id), merge),
        );

    /** A count's items, by id, with their item and size. */
    const itemsOf = (countId: number) =>
        areaItemRepo.find({
            where: { parentInventoryCount: { id: countId } },
            relations: ['countedInventoryItem', 'countedItemSize'],
            order: { id: 'ASC' },
        });

    const sizesOfItem = (itemId: number) =>
        sizeRepo.find({
            where: { inventoryItem: { id: itemId } },
            relations: ['package'],
            order: { id: 'ASC' },
        });

    /** Deletes sizes the tests created on seeded items (after their counts). */
    const deleteNewSizes = async () => {
        await sizeRepo
            .createQueryBuilder()
            .delete()
            .where('"inventoryItemId" IN (:...itemIds)', {
                itemIds: items.map((i) => i.id),
            })
            .andWhere('id NOT IN (:...sizeIds)', {
                sizeIds: sizes.map((sz) => sz.id),
            })
            .execute();
    };

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule({
            countServiceClass: TestableInventoryAreaCountService,
        });
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);
        locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);
        countService = module.get<TestableInventoryAreaCountService>(
            InventoryAreaCountService,
        );
        dataSource = module.get(DataSource);

        areaRepo = module.get(getRepositoryToken(InventoryArea));
        countRepo = module.get(getRepositoryToken(InventoryAreaCount));
        areaItemRepo = module.get(getRepositoryToken(InventoryAreaItem));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        // InventoryAreaCount derives its location from its area; seed a
        // location to authorize against, plus a second one for scoping tests.
        // Counted items must be in the location's business, so the primary
        // location sits in the business seedInventoryItems uses.
        const stockBusiness = await module
            .get<Repository<Business>>(getRepositoryToken(Business))
            .findOneByOrFail({
                id: await module
                    .get(InventoryItemTestingUtil)
                    .getDefaultBusinessId(),
            });
        ({
            locations: [location],
        } = await locationTestUtil.seedLocations(P, 1, stockBusiness));
        ({
            locations: [otherLocation],
        } = await locationTestUtil.seedLocations(`${P}-other`, 1));
        setAdminContext();

        ({ areas } = await testingUtil.seedAreas(P, location.id));
        ({ categories, vendors, packages, items, sizes } =
            await testingUtil.seedInventoryItems(P));
    });

    afterAll(async () => {
        await deleteNewSizes();
        await sizeRepo.delete(sizes.map((sz) => sz.id));
        await itemRepo.delete(items.map((i) => i.id));
        await packageRepo.delete(packages.map((p) => p.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await vendorRepo.delete(vendors.map((v) => v.id));
        await areaRepo.delete(areas.map((a) => a.id));
        await locationTestUtil.deleteLocations(P, [location, otherLocation]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        // registered first so it runs last (LIFO), after the counts that
        // reference the new sizes are gone
        testCtx.addCleanupFunction(deleteNewSizes);
        setAdminContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('count lifecycle (count items are a full set)', () => {
        let count: InventoryAreaCount;
        /** Count item ids as created, in the create request's order. */
        let createdIds: number[];

        it('creates the count at version 1 with its items, returned in incoming order', async () => {
            count = await countService.create(
                plainToInstance(InventoryAreaCountDto, {
                    locationId: location.id,
                    inventoryAreaId: areas[0].id,
                    countedInventoryItems: [
                        sizeIdRow(2, { amount: 3 }),
                        sizeIdRow(0, { amount: 1 }),
                        sizeIdRow(1, { amount: 2 }),
                    ],
                }),
            );
            expect(
                count.countedInventoryItems.map(
                    (i) => i.countedInventoryItem.id,
                ),
            ).toEqual([items[2].id, items[0].id, items[1].id]);
            expect(count.countedInventoryItems.map((i) => i.amount)).toEqual([
                3, 1, 2,
            ]);
            expect(
                count.countedInventoryItems.every(
                    (i) => i.locationId === location.id,
                ),
            ).toBe(true);
            expect(count.version).toBe(1);
            createdIds = count.countedInventoryItems.map((i) => i.id);

            const stored = await itemsOf(count.id);
            expect(stored.map((i) => i.id).sort((a, b) => a - b)).toEqual(
                [...createdIds].sort((a, b) => a - b),
            );
        });

        it('a count-items-only change updates rows by id, adds rows without id, deletes rows left out and bumps the version', async () => {
            const stored = await itemsOf(count.id);
            const byId = new Map(stored.map((i) => [i.id, i]));
            const [first, , third] = createdIds;

            const updated = await update(count, {
                countedInventoryItems: [
                    inventoryAreaItemToRowDto(byId.get(third)!, {
                        amount: 9,
                        countedInventoryItemId: items[3].id,
                        countedItemSizeId: sizes[6].id,
                    }),
                    sizeIdRow(4, { amount: 4 }),
                    inventoryAreaItemToRowDto(byId.get(first)!),
                ],
            });

            expect(updated.version).toBe(2);
            const after = await itemsOf(count.id);
            expect(after).toHaveLength(3);
            expect(after.map((i) => i.id)).not.toContain(createdIds[1]);
            const changed = after.find((i) => i.id === third)!;
            expect(changed.amount).toBe(9);
            expect(changed.countedInventoryItem.id).toBe(items[3].id);
            expect(changed.countedItemSize.id).toBe(sizes[6].id);
            const echoed = after.find((i) => i.id === first)!;
            expect(echoed.amount).toBe(3);
            expect(echoed.countedInventoryItem.id).toBe(items[2].id);
            const added = after.find((i) => !createdIds.includes(i.id))!;
            expect(added.countedInventoryItem.id).toBe(items[4].id);
            expect(added.amount).toBe(4);
        });

        it('an area-only change keeps the echoed items and bumps the version', async () => {
            const before = await itemsOf(count.id);
            const updated = await update(count, {
                inventoryAreaId: areas[1].id,
            });
            expect(updated.version).toBe(3);
            const reloaded = await countRepo.findOneOrFail({
                where: { id: count.id },
                relations: ['inventoryArea'],
            });
            expect(reloaded.inventoryArea.id).toBe(areas[1].id);
            expect(reloaded.locationId).toBe(location.id);
            expect(await itemsOf(count.id)).toEqual(before);
        });

        it('a stale version is VERSION_CONFLICT and leaves the count and its items untouched', async () => {
            const before = await itemsOf(count.id);
            await expect(
                update(count, {
                    inventoryAreaId: areas[2].id,
                    countedInventoryItems: [],
                    version: 2,
                }),
            ).rejects.toThrow(VersionConflictException);
            const after = await countRepo.findOneOrFail({
                where: { id: count.id },
                relations: ['inventoryArea'],
            });
            expect(after.version).toBe(3);
            expect(after.inventoryArea.id).toBe(areas[1].id);
            expect(await itemsOf(count.id)).toEqual(before);
        });

        it('deletes every item on []', async () => {
            const updated = await update(count, { countedInventoryItems: [] });
            expect(updated.version).toBe(4);
            expect(await itemsOf(count.id)).toHaveLength(0);
        });

        it('removes the count', async () => {
            await countService.remove(count.id);
            await expect(countService.findOne(count.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    describe('inline new sizes', () => {
        it('creates a new size on the counted item', async () => {
            const before = await sizesOfItem(items[0].id);
            const count = await createSeededCount(areas[0].id, [
                newSizeRow(0, { packageId: packages[1].id, cost: 3.5 }),
            ]);

            const after = await sizesOfItem(items[0].id);
            expect(after).toHaveLength(before.length + 1);
            const created = after.find(
                (sz) => !before.some((b) => b.id === sz.id),
            )!;
            expect(created.package.id).toBe(packages[1].id);
            expect(created.unit).toBe('oz');
            expect(created.measureAmount).toBe(7);
            expect(Number(created.cost)).toBe(3.5);

            const [counted] = await itemsOf(count.id);
            expect(counted.countedItemSize.id).toBe(created.id);
        });

        it("a count that creates a size bumps that inventory item's version, once per write", async () => {
            const version = async (id: number) =>
                (await itemRepo.findOneOrFail({ where: { id } })).version;
            const [bumped, untouched] = [items[0], items[1]];
            const before = await version(bumped.id);
            const untouchedBefore = await version(untouched.id);

            await createSeededCount(areas[0].id, [
                newSizeRow(0, { measureAmount: 77 }),
                newSizeRow(0, { measureAmount: 78 }),
                sizeIdRow(1),
            ]);
            expect(await version(bumped.id)).toBe(before + 1);
            expect(await version(untouched.id)).toBe(untouchedBefore);

            // reusing the now-existing size creates nothing, so no bump
            await createSeededCount(areas[0].id, [
                newSizeRow(0, { measureAmount: 77 }),
            ]);
            expect(await version(bumped.id)).toBe(before + 1);
        });

        it('two rows with the same new size share one created size', async () => {
            const before = await sizesOfItem(items[1].id);
            const count = await createSeededCount(areas[0].id, [
                newSizeRow(1, { amount: 2 }),
                sizeIdRow(2),
                newSizeRow(1, { amount: 5 }),
            ]);

            const after = await sizesOfItem(items[1].id);
            expect(after).toHaveLength(before.length + 1);
            const counted = (await itemsOf(count.id)).filter(
                (i) => i.countedInventoryItem.id === items[1].id,
            );
            expect(counted).toHaveLength(2);
            expect(counted[0].countedItemSize.id).toBe(
                counted[1].countedItemSize.id,
            );
        });

        it('a new size that matches an existing size of the item reuses it', async () => {
            const [existing] = await sizesOfItem(items[2].id);
            const before = await sizesOfItem(items[2].id);
            const count = await createSeededCount(areas[0].id, [
                newSizeRow(2, {
                    packageId: existing.package.id,
                    unit: existing.unit,
                    measureAmount: existing.measureAmount,
                }),
            ]);

            expect(await sizesOfItem(items[2].id)).toHaveLength(before.length);
            const [counted] = await itemsOf(count.id);
            expect(counted.countedItemSize.id).toBe(existing.id);
        });

        it("creates a new size on update too, bumping the item's version", async () => {
            const count = await createSeededCount(areas[0].id, [sizeIdRow(3)]);
            const before = await sizesOfItem(items[3].id);
            const [current] = await itemsOf(count.id);
            const itemVersion = (
                await itemRepo.findOneOrFail({ where: { id: items[3].id } })
            ).version;

            await update(count, {
                countedInventoryItems: [
                    plainToInstance(InventoryAreaItemRowDto, {
                        ...inventoryAreaItemToRowDto(current),
                        countedItemSizeId: undefined,
                        newItemSize: newSizeRow(3).newItemSize,
                    }),
                ],
            });

            const after = await sizesOfItem(items[3].id);
            expect(after).toHaveLength(before.length + 1);
            const [updated] = await itemsOf(count.id);
            expect(updated.id).toBe(current.id);
            expect(
                before.some((sz) => sz.id === updated.countedItemSize.id),
            ).toBe(false);
            expect(
                (await itemRepo.findOneOrFail({ where: { id: items[3].id } }))
                    .version,
            ).toBe(itemVersion + 1);
        });

        it.each([
            [
                'both',
                () =>
                    plainToInstance(InventoryAreaItemRowDto, {
                        ...newSizeRow(4),
                        countedItemSizeId: sizes[8].id,
                    }),
            ],
            ['neither', () => sizeIdRow(4, { countedItemSizeId: undefined })],
        ])(
            '%s size references is INCONSISTENT_STATE at the row index, nothing written',
            async (_label, bad) => {
                const before = await sizesOfItem(items[4].id);
                const err: unknown = await countService
                    .create(
                        plainToInstance(InventoryAreaCountDto, {
                            locationId: location.id,
                            inventoryAreaId: areas[0].id,
                            countedInventoryItems: [sizeIdRow(0), bad()],
                        }),
                    )
                    .catch((e: unknown) => e);
                expect(err).toBeInstanceOf(ValidationException);
                expectValidationErrorCode(
                    (err as ValidationException).errors,
                    [{ prop: 'countedInventoryItems', index: 1 }],
                    'INCONSISTENT_STATE',
                );
                expect(await sizesOfItem(items[4].id)).toEqual(before);
            },
        );
    });

    it('should find seeded count in findAll filtered by inventoryArea', async () => {
        const count = await createSeededCount(areas[3].id);
        const result = await countService.findAll({
            filters: [`inventoryArea=${areas[3].id}`],
            limit: 100,
        });
        const found = result.items.find((c) => c.id === count.id);
        expect(found).toBeDefined();
        expect(
            result.items.every(
                (c) => c.inventoryArea?.id === areas[3].id || !c.inventoryArea,
            ),
        ).toBe(true);
    });

    it('should find seeded count in findAll search results', async () => {
        const count = await createSeededCount(areas[0].id, [sizeIdRow(0)]);
        const result = await countService.findAll({
            search: items[0].name,
            limit: 100,
        });
        const found = result.items.find((c) => c.id === count.id);
        expect(found).toBeDefined();
    });

    it('should find seeded count in findAll within date range', async () => {
        const count = await createSeededCount(areas[0].id);
        const today = new Date();
        const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        const endOfMonth = new Date(
            today.getFullYear(),
            today.getMonth() + 1,
            0,
        );
        const startDate = startOfMonth.toISOString().split('T')[0];
        const endDate = endOfMonth.toISOString().split('T')[0];

        const result = await countService.findAll({
            limit: 100,
            startDate,
            endDate,
        });
        const found = result.items.find((c) => c.id === count.id);
        expect(found).toBeDefined();
    });

    it('should find one count with relations', async () => {
        const count = await createSeededCount(areas[0].id);
        const result = await countService.findOne(count.id, ['inventoryArea']);
        expect(result.id).toBe(count.id);
        expect(result.inventoryArea.id).toBe(areas[0].id);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(countService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('location scoping (inherited from LocationScopedServiceBase)', () => {
        it("createEntity rejects a caller not authorized for the target area's (derived) location", async () => {
            requestContext.setContext({
                isOwner: false,
                locations: [],
            });
            // createEntity directly: ServiceBase.create wraps what it throws
            // as a DatabaseException
            await expect(
                dataSource.transaction((manager) =>
                    countService.createEntityForTest(
                        plainToInstance(InventoryAreaCountDto, {
                            locationId: location.id,
                            inventoryAreaId: areas[0].id,
                            countedInventoryItems: [],
                        }),
                        manager,
                    ),
                ),
            ).rejects.toThrow(ForbiddenException);
        });

        it('findOne throws NotFoundException for a count at a location the caller is not assigned to', async () => {
            const otherArea = await areaRepo.save({
                name: `${P}-other-location-area`,
                locationId: otherLocation.id,
            } as InventoryArea);
            const otherCount = await countRepo.save({
                inventoryArea: otherArea,
                locationId: otherLocation.id,
            } as InventoryAreaCount);

            requestContext.setContext({
                isOwner: false,
                locations: [{ locationId: location.id, roles: ['staff'] }],
            });
            await expect(countService.findOne(otherCount.id)).rejects.toThrow(
                NotFoundException,
            );

            await countRepo.delete(otherCount.id);
            await areaRepo.delete(otherArea.id);
        });

        it('isOwner bypasses per-location authorization when deriving the location from the target area', async () => {
            requestContext.setContext({
                isOwner: true,
                locations: [],
            });
            const count = await createSeededCount(areas[0].id);
            expect(count.locationId).toBe(areas[0].locationId);
        });
    });
});
