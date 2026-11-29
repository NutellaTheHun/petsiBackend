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
import { InventoryAreaCount } from '../../inventory-areas/entities/inventory-area-count.entity';
import { InventoryAreaItem } from '../../inventory-areas/entities/inventory-area-item.entity';
import { InventoryArea } from '../../inventory-areas/entities/inventory-area.entity';
import { getInventoryAreasTestingModule } from '../../inventory-areas/utils/inventory-areas-testing.module';
import { InventoryAreaTestUtil } from '../../inventory-areas/utils/inventory-area-test.util';
import { InventoryItemSizeRowDto } from '../dto/inventory-item-size/inventory-item-size-row.dto';
import { InventoryItemDto } from '../dto/inventory-item/inventory-item.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { inventoryItemSizeToRowDto } from '../utils/entity-transformers/inventory-item-size.dto.transformer';
import { inventoryItemToDto } from '../utils/entity-transformers/inventory-item.dto.transformer';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemService } from './inventory-item.service';

const P = `t${Date.now()}`;

/**
 * A size counted in an inventory count can't be removed: the item update is
 * refused with `IN_USE` on `sizes`, and the FK from count items to sizes
 * (`RESTRICT`) refuses a direct delete.
 */
describe('inventory item sizes in use by counts', () => {
    let itemService: InventoryItemService;

    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;
    let packageRepo: Repository<InventoryItemPackage>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let areaRepo: Repository<InventoryArea>;
    let countRepo: Repository<InventoryAreaCount>;
    let areaItemRepo: Repository<InventoryAreaItem>;

    let seeded: Awaited<ReturnType<InventoryItemTestingUtil['seedSizes']>>;
    let areas: InventoryArea[];
    let counts: InventoryAreaCount[];

    /** The item under test: sizes [counted, uncounted, counted]. */
    let item: InventoryItem;
    let counted: InventoryItemSize[];
    let uncounted: InventoryItemSize;
    let countRows: InventoryAreaItem[];

    const sizesOf = (itemId: number) =>
        sizeRepo.find({
            where: { inventoryItem: { id: itemId } },
            relations: ['package'],
            order: { id: 'ASC' },
        });

    const rowsFor = (sizes: InventoryItemSize[]) =>
        sizes.map((s) => inventoryItemSizeToRowDto(s));

    /** The stored item as its full DTO (current version), with `sizes` replaced. */
    const fullDto = async (sizes: InventoryItemSizeRowDto[]) =>
        inventoryItemToDto(
            await itemRepo.findOneOrFail({
                where: { id: item.id },
                relations: ['sizes', 'sizes.package', 'category', 'vendor'],
            }),
            { sizes },
        );

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        itemService = module.get(InventoryItemService);
        const areaUtil = module.get(InventoryAreaTestUtil);
        const itemUtil = module.get(InventoryItemTestingUtil);

        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        areaRepo = module.get(getRepositoryToken(InventoryArea));
        countRepo = module.get(getRepositoryToken(InventoryAreaCount));
        areaItemRepo = module.get(getRepositoryToken(InventoryAreaItem));

        // counts and stock share the fixture business (see inventory-areas CLAUDE.md)
        seeded = await itemUtil.seedSizes(P);
        ({ areas, counts } = await areaUtil.seedCounts(P));

        const pkg = seeded.packages;
        item = await itemService.create(
            plainToInstance(InventoryItemDto, {
                businessId: seeded.items[0].businessId,
                name: `${P}-counted-item`,
                categoryId: null,
                vendorId: null,
                sizes: [0, 1, 2].map((i) =>
                    plainToInstance(InventoryItemSizeRowDto, {
                        packageId: pkg[i].id,
                        unit: 'lb',
                        measureAmount: i + 1,
                        cost: null,
                    }),
                ),
            }),
        );
        const sizes = await sizesOf(item.id);
        counted = [sizes[0], sizes[2]];
        uncounted = sizes[1];

        countRows = await areaItemRepo.save(
            counted.map((size, i) =>
                areaItemRepo.create({
                    locationId: counts[i].locationId,
                    parentInventoryCount: { id: counts[i].id },
                    countedInventoryItem: { id: item.id },
                    countedItemSize: { id: size.id },
                    amount: 3,
                }),
            ),
        );
    });

    afterAll(async () => {
        await areaItemRepo.delete(countRows.map((r) => r.id));
        await itemRepo.delete(item.id);
        await countRepo.delete(counts.map((c) => c.id));
        await areaRepo.delete(areas.map((a) => a.id));
        await sizeRepo.delete(seeded.sizes.map((s) => s.id));
        await itemRepo.delete(seeded.items.map((i) => i.id));
        await packageRepo.delete(seeded.packages.map((p) => p.id));
        await categoryRepo.delete(seeded.categories.map((c) => c.id));
        await vendorRepo.delete(seeded.vendors.map((v) => v.id));
    });

    it('returns IN_USE on `sizes` with the counted size ids, and leaves sizes and count rows intact', async () => {
        const before = await sizesOf(item.id);
        try {
            await itemService.update(
                item.id,
                await fullDto(rowsFor([uncounted])),
            );
            throw new Error('expected ValidationException');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidationException);
            const errors = (e as ValidationException).errors;
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload(
                    'IN_USE',
                    counted.map((s) => s.id).sort((a, b) => a - b),
                    ['sizes'],
                ),
            );
        }

        expect(await sizesOf(item.id)).toEqual(before);
        const rows = await areaItemRepo.find({
            where: { id: countRows[0].id },
            relations: ['countedItemSize'],
        });
        expect(rows[0].countedItemSize.id).toBe(counted[0].id);
        expect(
            await areaItemRepo.count({
                where: { countedInventoryItem: { id: item.id } },
            }),
        ).toBe(2);
    });

    it('`sizes: []` on a counted item is IN_USE too', async () => {
        await expect(
            itemService.update(item.id, await fullDto([])),
        ).rejects.toBeInstanceOf(ValidationException);
        expect(await sizesOf(item.id)).toHaveLength(3);
    });

    it('a direct delete of a counted size is refused by the FK', async () => {
        await expect(sizeRepo.delete(counted[0].id)).rejects.toThrow();
        expect(
            await sizeRepo.findOne({ where: { id: counted[0].id } }),
        ).not.toBeNull();
    });

    it('removing only uncounted sizes succeeds', async () => {
        await itemService.update(item.id, await fullDto(rowsFor(counted)));
        expect((await sizesOf(item.id)).map((s) => s.id)).toEqual(
            counted.map((s) => s.id),
        );
    });
});
