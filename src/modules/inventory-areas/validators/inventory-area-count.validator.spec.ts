import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { InventoryItemCategory } from '../../inventory-items/entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItemSize } from '../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../../inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { Location } from '../../locations/entities/location.entity';
import { seedLocation } from '../../locations/utils/location-test.util';
import { InventoryAreaCountDto } from '../dto/inventory-area-count/inventory-area-count.dto';
import { InventoryAreaItemRowDto } from '../dto/inventory-area-item/inventory-area-item-row.dto';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { inventoryAreaCountToDto } from '../utils/entity-transformers/inventory-area-count.dto.transformer';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaCountValidator } from './inventory-area-count.validator';

const P = `t${Date.now()}`;

describe('inventory area count validator', () => {
    let testingUtil: InventoryAreaTestUtil;
    let testCtx: DatabaseTestContext;

    let validator: InventoryAreaCountValidator;
    let countRepo: Repository<InventoryAreaCount>;
    let areaRepo: Repository<InventoryArea>;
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
    let areaItems: InventoryAreaItem[];
    let locationRepo: Repository<Location>;
    let otherLocation: Location;
    let otherLocationArea: InventoryArea;

    const reloadCount = async (id: number) =>
        countRepo.findOneOrFail({
            where: { id },
            relations: [
                'inventoryArea',
                'countedInventoryItems',
                'countedInventoryItems.countedItemSize',
                'countedInventoryItems.countedItemSize.package',
                'countedInventoryItems.countedItemSize.inventoryItem',
                'countedInventoryItems.countedInventoryItem',
            ],
        });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);

        validator = module.get<InventoryAreaCountValidator>(
            InventoryAreaCountValidator,
        );

        countRepo = module.get(getRepositoryToken(InventoryAreaCount));
        areaRepo = module.get(getRepositoryToken(InventoryArea));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));

        ({
            areas,
            counts,
            categories,
            vendors,
            packages,
            items,
            sizes,
            areaItems,
        } = await testingUtil.seedItemCounts(P));

        // a second location of the same business, so only the location differs
        locationRepo = module.get(getRepositoryToken(Location));
        const { businessId } = await locationRepo.findOneByOrFail({
            id: areas[0].locationId,
        });
        otherLocation = await seedLocation(
            locationRepo,
            P,
            { id: businessId },
            'other-location',
        );
        otherLocationArea = await areaRepo.save({
            name: `${P}-other-location-area`,
            locationId: otherLocation.id,
        });
    });

    afterAll(async () => {
        await countRepo.delete(counts.map((c) => c.id));
        await sizeRepo.delete(sizes.map((s) => s.id));
        await itemRepo.delete(items.map((i) => i.id));
        await packageRepo.delete(packages.map((p) => p.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await vendorRepo.delete(vendors.map((v) => v.id));
        await areaRepo.delete([
            ...areas.map((a) => a.id),
            otherLocationArea.id,
        ]);
        await locationRepo.delete(otherLocation.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** A row counting items[idx] in its first seeded size (sizes[idx * 2]). */
    const row = (idx: number, fields: Record<string, unknown> = {}) =>
        plainToInstance(InventoryAreaItemRowDto, {
            countedInventoryItemId: items[idx].id,
            countedItemSizeId: sizes[idx * 2].id,
            amount: 1,
            ...fields,
        });

    /** A row counting items[idx] in a new size. */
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

    const create = (rows: InventoryAreaItemRowDto[]) =>
        validator.validateDto(
            plainToInstance(InventoryAreaCountDto, {
                locationId: areas[0].locationId,
                inventoryAreaId: areas[0].id,
                countedInventoryItems: rows,
            }),
            'root',
        );

    /** Validates the stored count's full DTO, with `merge` applied. */
    const update = async (
        countId: number,
        merge: Partial<InventoryAreaCountDto>,
    ) => {
        const stored = await reloadCount(countId);
        return validator.validateDto(
            inventoryAreaCountToDto(stored, merge),
            countId,
            stored,
        );
    };

    /** Validates the stored count with `rows` appended to its current ones. */
    const updateAdding = async (
        countId: number,
        rows: InventoryAreaItemRowDto[],
    ) => {
        const stored = await reloadCount(countId);
        const dto = inventoryAreaCountToDto(stored);
        return update(countId, {
            countedInventoryItems: [...dto.countedInventoryItems, ...rows],
        });
    };

    const at = (index: number) => [{ prop: 'countedInventoryItems', index }];

    it('accepts a create with an existing size and a new size', async () => {
        expect(await create([row(0), newSizeRow(1)])).toBeNull();
    });

    it('accepts an update that echoes the current rows and adds one', async () => {
        expect(await updateAdding(counts[0].id, [newSizeRow(2)])).toBeNull();
    });

    it('a row id on create is INCONSISTENT_STATE at its index', async () => {
        const errors = await create([row(0), row(1, { id: areaItems[0].id })]);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            at(1),
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'id',
            ]),
        );
    });

    it("a row id of another count's item is INVALID_REFERENCE at its index", async () => {
        const own = areaItems.filter(
            (i) => i.parentInventoryCount.id === counts[0].id,
        );
        const foreign = areaItems.find(
            (i) => i.parentInventoryCount.id === counts[1].id,
        )!;

        const errors = await updateAdding(counts[0].id, [
            row(3, { id: foreign.id }),
        ]);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            at(own.length),
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
    });

    describe('location', () => {
        it('an echoed locationId passes, and the area may change within the location', async () => {
            const stored = await reloadCount(counts[0].id);
            const otherArea = areas.find(
                (a) => a.id !== stored.inventoryArea.id,
            )!;
            expect(
                await update(counts[0].id, { inventoryAreaId: otherArea.id }),
            ).toBeNull();
        });

        it('a changed locationId is IMMUTABLE_FIELD', async () => {
            const errors = await update(counts[0].id, {
                locationId: otherLocation.id,
            });
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'locationId',
                ]),
            );
        });

        it('an area at another location is REFERENCE_NOT_FOUND on update', async () => {
            const errors = await update(counts[0].id, {
                inventoryAreaId: otherLocationArea.id,
            });
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'inventoryArea',
                ]),
            );
        });

        it("an area at another location than the count's is REFERENCE_NOT_FOUND on create", async () => {
            const errors = await validator.validateDto(
                plainToInstance(InventoryAreaCountDto, {
                    locationId: areas[0].locationId,
                    inventoryAreaId: otherLocationArea.id,
                    countedInventoryItems: [],
                }),
                'root',
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'inventoryArea',
                ]),
            );
        });
    });

    it('value errors are reported at the right index', async () => {
        const errors = await create([
            row(0),
            row(1, { amount: 0 }),
            // a size of items[0] counted against items[2]
            row(2, { countedItemSizeId: sizes[0].id }),
        ]);
        expectValidationErrorSize(errors, 2);
        expectValidationErrorPayload(
            errors,
            at(1),
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['amount']),
        );
        expectValidationErrorPayload(
            errors,
            at(2),
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'countedItemSize',
            ]),
        );
    });

    it.each([
        [
            'both',
            () =>
                plainToInstance(InventoryAreaItemRowDto, {
                    ...newSizeRow(1),
                    countedItemSizeId: sizes[2].id,
                }),
        ],
        ['neither', () => row(1, { countedItemSizeId: undefined })],
    ])(
        '%s size references is INCONSISTENT_STATE at the row index',
        async (_label, bad) => {
            const errors = await create([row(0), bad()]);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                at(1),
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'countedItemSizeId',
                    'newItemSize',
                ]),
            );
        },
    );

    it('a new size follows the inventory item size rules, under the row newItemSize entry', async () => {
        const errors = await create([
            newSizeRow(0, { measureAmount: 0 }),
            newSizeRow(1, { packageId: 9_999_999, cost: 0 }),
        ]);
        expectValidationErrorSize(errors, 3);
        expectValidationErrorPayload(
            errors,
            [...at(0), { prop: 'newItemSize' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'measureAmount',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [...at(1), { prop: 'newItemSize' }],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'package',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [...at(1), { prop: 'newItemSize' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['cost']),
        );
    });

    it('a missing inventory area is REFERENCE_NOT_FOUND', async () => {
        const errors = await validator.validateDto(
            plainToInstance(InventoryAreaCountDto, {
                locationId: areas[0].locationId,
                inventoryAreaId: 9_999_999,
                countedInventoryItems: [],
            }),
            'root',
        );
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'inventoryArea',
            ]),
        );
    });
});
