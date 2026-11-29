import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    findValidationErrorResponseByPath,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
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
import { InventoryItemValidator } from './inventory-item.validator';

const P = `t${Date.now()}`;

describe('inventory item validator', () => {
    let testingUtil: InventoryItemTestingUtil;
    let testCtx: DatabaseTestContext;

    let validator: InventoryItemValidator;
    let itemRepo: Repository<InventoryItem>;
    let categoryRepo: Repository<InventoryItemCategory>;
    let vendorRepo: Repository<InventoryItemVendor>;
    let packageRepo: Repository<InventoryItemPackage>;
    let sizeRepo: Repository<InventoryItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: InventoryItemCategory[];
    let vendors: InventoryItemVendor[];
    let packages: InventoryItemPackage[];
    let items: InventoryItem[];
    let sizes: InventoryItemSize[];

    /** A second business, for per-business uniqueness and same-business edges. */
    let otherBusiness: Business;
    let other: Awaited<ReturnType<InventoryItemTestingUtil['seedSizes']>>;

    const loadItem = (id: number) =>
        itemRepo.findOneOrFail({
            where: { id },
            relations: ['sizes', 'sizes.package', 'category', 'vendor'],
        });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        validator = module.get<InventoryItemValidator>(InventoryItemValidator);
        itemRepo = module.get(getRepositoryToken(InventoryItem));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ categories, vendors, packages, items, sizes } =
            await testingUtil.seedSizes(P, business.id));
        other = await testingUtil.seedSizes(`${P}-other`, otherBusiness.id);
    });

    afterAll(async () => {
        await sizeRepo.delete([...sizes, ...other.sizes].map((s) => s.id));
        await itemRepo.delete([...items, ...other.items].map((i) => i.id));
        await packageRepo.delete(
            [...packages, ...other.packages].map((p) => p.id),
        );
        await categoryRepo.delete(
            [...categories, ...other.categories].map((c) => c.id),
        );
        await vendorRepo.delete(
            [...vendors, ...other.vendors].map((v) => v.id),
        );
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    const row = (fields: Record<string, unknown>) =>
        plainToInstance(InventoryItemSizeRowDto, { cost: null, ...fields });

    /** A valid new size row on `packages[pkg]`. */
    const newRow = (pkg: number, overrides: Record<string, unknown> = {}) =>
        row({
            packageId: packages[pkg].id,
            unit: 'lb',
            measureAmount: 5 + pkg,
            cost: 10.99,
            ...overrides,
        });

    const createDto = (overrides: Record<string, unknown>) =>
        plainToInstance(InventoryItemDto, {
            businessId: business.id,
            name: `${P}-new-item`,
            categoryId: categories[3].id,
            vendorId: vendors[0].id,
            sizes: [],
            ...overrides,
        });

    /** The full DTO echoing `item` (its version too), with `sizes` replaced when given. */
    const echoDto = (item: InventoryItem, sizes?: unknown[]) =>
        inventoryItemToDto(
            item,
            sizes ? { sizes: sizes as InventoryItemSizeRowDto[] } : {},
        );

    it('successfully validate create with no validation errors', async () => {
        const dto = createDto({ sizes: [newRow(0), newRow(1)] });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto = createDto({ name: items[0].name });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate create: value errors are reported at the row index', async () => {
        const dto = createDto({
            sizes: [
                newRow(0, { cost: -1 }),
                newRow(1),
                newRow(2, { measureAmount: 0 }),
            ],
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 2);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['cost']),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: 2 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'measureAmount',
            ]),
        );
        expect(
            findValidationErrorResponseByPath(errors, [
                { prop: 'sizes', index: 1 },
            ]),
        ).toBeNull();
    });

    it('fail validate create: a row id is INCONSISTENT_STATE at its index', async () => {
        const dto = createDto({
            sizes: [newRow(0), newRow(1, { id: sizes[0].id })],
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: 1 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'id',
            ]),
        );
    });

    it('fail validate create: duplicate rows are reported with their indexes', async () => {
        const dto = createDto({
            sizes: [newRow(0), newRow(1), newRow(0, { cost: 2 })],
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['sizes'],
                [0, 2],
            ),
        );
    });

    it('successfully validate update: echoed, changed and new rows', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        const newCategory = categories.find(
            (c) => c.id !== itemToUpdate.category?.id,
        );
        if (!newCategory) throw new Error('new category not found');

        const echoed = echoDto(itemToUpdate).sizes ?? [];
        const dto = inventoryItemToDto(itemToUpdate, {
            name: `${P}-updated-item`,
            categoryId: newCategory.id,
            sizes: [
                { ...echoed[0], cost: 3.5 },
                ...echoed.slice(1),
                newRow(4, { unit: 'oz', measureAmount: 20 }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            itemToUpdate.id,
            itemToUpdate,
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        const dto = inventoryItemToDto(itemToUpdate, {
            name: items[1].name,
        });
        const errors = await validator.validateDto(
            dto,
            items[0].id,
            itemToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: value errors on existing and new rows at their indexes', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        const [first, second] = echoDto(itemToUpdate).sizes ?? [];
        const dto = echoDto(itemToUpdate, [
            first,
            { ...second, measureAmount: 0 },
            newRow(3, { cost: -1 }),
        ]);

        const errors = await validator.validateDto(
            dto,
            itemToUpdate.id,
            itemToUpdate,
        );
        expectValidationErrorSize(errors, 2);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: 1 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'measureAmount',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: 2 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['cost']),
        );
    });

    it("fail validate update: another item's size id is INVALID_REFERENCE at its index", async () => {
        const itemToUpdate = await loadItem(items[0].id);
        const otherItem = await loadItem(items[1].id);
        const echoed = echoDto(itemToUpdate).sizes ?? [];
        const foreign = echoDto(otherItem).sizes ?? [];
        const dto = echoDto(itemToUpdate, [...echoed, foreign[0]]);

        const errors = await validator.validateDto(
            dto,
            itemToUpdate.id,
            itemToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', index: echoed.length }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
    });

    it('successfully validate update: removing uncounted sizes and `sizes: []`', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        expect(
            await validator.validateDto(
                echoDto(itemToUpdate, []),
                itemToUpdate.id,
                itemToUpdate,
            ),
        ).toBeNull();
    });

    describe('business partitioning', () => {
        it('successfully validate create: same name in another business', async () => {
            const dto = createDto({
                businessId: otherBusiness.id,
                name: items[0].name,
                categoryId: other.categories[3].id,
                vendorId: other.vendors[0].id,
            });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });

        it('fail validate create: businessId missing', async () => {
            const dto = createDto({
                businessId: undefined,
                categoryId: undefined,
                vendorId: undefined,
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                    'businessId',
                ]),
            );
        });

        it('successfully validate update: an echoed businessId passes', async () => {
            const itemToUpdate = await loadItem(items[0].id);
            const dto = inventoryItemToDto(itemToUpdate);
            expect(dto.businessId).toBe(business.id);
            const errors = await validator.validateDto(
                dto,
                itemToUpdate.id,
                itemToUpdate,
            );
            expect(errors).toBeNull();
        });

        it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
            const itemToUpdate = await loadItem(items[0].id);
            const dto = inventoryItemToDto(itemToUpdate, {
                businessId: otherBusiness.id,
            });
            const errors = await validator.validateDto(
                dto,
                itemToUpdate.id,
                itemToUpdate,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'businessId',
                ]),
            );
        });

        it('fail validate create: category from another business', async () => {
            const dto = createDto({ categoryId: other.categories[3].id });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'category',
                ]),
            );
        });

        it('fail validate create: vendor from another business', async () => {
            const dto = createDto({ vendorId: other.vendors[0].id });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'vendor',
                ]),
            );
        });

        it("fail validate create: size's package from another business", async () => {
            const dto = createDto({
                sizes: [
                    newRow(0),
                    row({
                        packageId: other.packages[0].id,
                        unit: 'lb',
                        measureAmount: 5,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'sizes', index: 1 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'package',
                ]),
            );
        });

        it("fail validate update: size's package changed to another business's", async () => {
            const itemToUpdate = await loadItem(items[2].id);
            const echoed = echoDto(itemToUpdate).sizes ?? [];
            const dto = echoDto(itemToUpdate, [
                { ...echoed[0], packageId: other.packages[1].id },
                ...echoed.slice(1),
            ]);
            const errors = await validator.validateDto(
                dto,
                itemToUpdate.id,
                itemToUpdate,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'sizes', index: 0 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'package',
                ]),
            );
        });

        it("fail validate update: a size of another business's item", async () => {
            const itemToUpdate = await loadItem(items[0].id);
            const foreignItem = await loadItem(other.items[0].id);
            const echoed = echoDto(itemToUpdate).sizes ?? [];
            const foreign = echoDto(foreignItem).sizes ?? [];
            const dto = echoDto(itemToUpdate, [foreign[0], ...echoed]);
            const errors = await validator.validateDto(
                dto,
                itemToUpdate.id,
                itemToUpdate,
            );
            expectValidationErrorPayload(
                errors,
                [{ prop: 'sizes', index: 0 }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
        });
    });
});
