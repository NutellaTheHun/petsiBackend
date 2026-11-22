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
import { CreateInventoryAreaCountDto } from '../dto/inventory-area-count/create-inventory-area-count.dto';
import { UpdateInventoryAreaCountDto } from '../dto/inventory-area-count/update-inventory-area-count.dto';
import { InventoryAreaItemRowDto } from '../dto/inventory-area-item/inventory-area-item-row.dto';
import { InventoryAreaItem } from '../entities/inventory-area-item.entity';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { inventoryAreaCountToUpdateDto } from '../utils/entity-transformers/inventory-area-count.dto.transformer';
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
            plainToInstance(CreateInventoryAreaCountDto, {
                inventoryAreaId: areas[0].id,
                countedInventoryItems: rows,
            }),
            'root',
        );

    const update = (countId: number, rows: InventoryAreaItemRowDto[]) =>
        validator.validateDto(
            plainToInstance(UpdateInventoryAreaCountDto, {
                inventoryAreaId: areas[0].id,
                countedInventoryItems: rows,
            }),
            countId,
        );

    const at = (index: number) => [{ prop: 'countedInventoryItems', index }];

    it('accepts a create with an existing size and a new size', async () => {
        expect(await create([row(0), newSizeRow(1)])).toBeNull();
    });

    it('accepts an update that echoes the current rows and adds one', async () => {
        const loaded = await reloadCount(counts[0].id);
        const dto = inventoryAreaCountToUpdateDto(loaded);
        const errors = await update(counts[0].id, [
            ...(dto.countedInventoryItems ?? []),
            newSizeRow(2),
        ]);
        expect(errors).toBeNull();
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
        const loaded = await reloadCount(counts[0].id);
        const dto = inventoryAreaCountToUpdateDto(loaded);
        expect(dto.countedInventoryItems).toHaveLength(own.length);

        const errors = await update(counts[0].id, [
            ...(dto.countedInventoryItems ?? []),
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
            plainToInstance(CreateInventoryAreaCountDto, {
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
