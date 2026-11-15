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
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { NestedCreateInventoryItemSizeDto } from '../dto/inventory-item-size/nested-create-inventory-item-size.dto';
import { NestedUpdateInventoryItemSizeDto } from '../dto/inventory-item-size/nested-update-inventory-item-size.dto';
import { CreateInventoryItemDto } from '../dto/inventory-item/create-inventory-item.dto';
import { UpdateInventoryItemDto } from '../dto/inventory-item/update-inventory-item.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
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

    it('successfully validate create with no validation errors', async () => {
        const dto: CreateInventoryItemDto = plainToInstance(
            CreateInventoryItemDto,
            {
                businessId: business.id,
                name: `${P}-new-item`,
                categoryId: categories[3].id,
                vendorId: vendors[0].id,
                sizes: [
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c1',
                        packageId: packages[0].id,
                        unit: 'lb',
                        measureAmount: 5,
                        cost: 10.99,
                    }),
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c2',
                        packageId: packages[1].id,
                        unit: 'oz',
                        measureAmount: 10,
                        cost: 20.99,
                    }),
                ],
            },
        );
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: CreateInventoryItemDto = plainToInstance(
            CreateInventoryItemDto,
            {
                businessId: business.id,
                name: items[0].name,
                categoryId: categories[3].id,
                vendorId: vendors[0].id,
                sizes: [],
            },
        );
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate create: nestedCreateInventoryItemSizeDto errors: measureAmount with value 0', async () => {
        const dto: CreateInventoryItemDto = plainToInstance(
            CreateInventoryItemDto,
            {
                businessId: business.id,
                name: `${P}-new-item-2`,
                categoryId: categories[3].id,
                vendorId: vendors[0].id,
                sizes: [
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c1',
                        packageId: packages[0].id,
                        unit: 'lb',
                        measureAmount: 0,
                        cost: 10.99,
                    }),
                ],
            },
        );
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', id: 'c1' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'measureAmount',
            ]),
        );
    });

    it('fail validate create: nestedCreateInventoryItemSizeDto errors: cost with value 0', async () => {
        const dto: CreateInventoryItemDto = plainToInstance(
            CreateInventoryItemDto,
            {
                businessId: business.id,
                name: `${P}-new-item-3`,
                categoryId: categories[3].id,
                vendorId: vendors[0].id,
                sizes: [
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c1',
                        packageId: packages[0].id,
                        unit: 'lb',
                        measureAmount: 5,
                        cost: -1,
                    }),
                ],
            },
        );
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', id: 'c1' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['cost']),
        );
    });

    it('successfully validate update with no validation errors', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        const newCategory = categories.find(
            (c) => c.id !== itemToUpdate.category?.id,
        );
        if (!newCategory) throw new Error('new category not found');
        const newVendor = vendors.find((v) => v.id !== itemToUpdate.vendor?.id);
        if (!newVendor) throw new Error('new vendor not found');

        const dto: UpdateInventoryItemDto = plainToInstance(
            UpdateInventoryItemDto,
            {
                name: `${P}-updated-item`,
                categoryId: newCategory.id,
                vendorId: newVendor.id,
                sizes: [
                    plainToInstance(NestedUpdateInventoryItemSizeDto, {
                        id: itemToUpdate.sizes[0].id,
                        packageId: itemToUpdate.sizes[0].package.id,
                        unit: itemToUpdate.sizes[0].unit,
                        measureAmount: itemToUpdate.sizes[0].measureAmount,
                        cost: itemToUpdate.sizes[0].cost,
                    }),
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c1',
                        packageId: packages[4].id,
                        unit: 'oz',
                        measureAmount: 20,
                        cost: 30.99,
                    }),
                ],
            },
        );

        const errors = await validator.validateDto(dto, itemToUpdate.id);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const dto: UpdateInventoryItemDto = plainToInstance(
            UpdateInventoryItemDto,
            {
                name: items[1].name,
                categoryId: categories[3].id,
                vendorId: vendors[0].id,
                sizes: [],
            },
        );
        const errors = await validator.validateDto(dto, items[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: nestedUpdateInventoryItemSizeDto errors: measureAmount with value 0', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        if (!itemToUpdate.category || !itemToUpdate.vendor)
            throw new Error('item relations missing');

        const dto: UpdateInventoryItemDto = plainToInstance(
            UpdateInventoryItemDto,
            {
                name: itemToUpdate.name,
                categoryId: itemToUpdate.category.id,
                vendorId: itemToUpdate.vendor.id,
                sizes: [
                    plainToInstance(NestedUpdateInventoryItemSizeDto, {
                        id: itemToUpdate.sizes[0].id,
                        measureAmount: 0,
                    }),
                ],
            },
        );

        const errors = await validator.validateDto(dto, itemToUpdate.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', id: itemToUpdate.sizes[0].id }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'measureAmount',
            ]),
        );
    });

    it('fail validate update: nestedUpdateInventoryItemSizeDto errors: cost with value 0', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        if (!itemToUpdate.category || !itemToUpdate.vendor)
            throw new Error('item relations missing');

        const dto: UpdateInventoryItemDto = plainToInstance(
            UpdateInventoryItemDto,
            {
                name: itemToUpdate.name,
                categoryId: itemToUpdate.category.id,
                vendorId: itemToUpdate.vendor.id,
                sizes: [
                    plainToInstance(NestedUpdateInventoryItemSizeDto, {
                        id: itemToUpdate.sizes[0].id,
                        cost: -1,
                    }),
                ],
            },
        );

        const errors = await validator.validateDto(dto, itemToUpdate.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', id: itemToUpdate.sizes[0].id }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['cost']),
        );
    });

    it('fail validate update: nestedCreateInventoryItemSizeDto errors: measureAmount with value 0', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        if (!itemToUpdate.category || !itemToUpdate.vendor)
            throw new Error('item relations missing');

        const dto: UpdateInventoryItemDto = plainToInstance(
            UpdateInventoryItemDto,
            {
                name: itemToUpdate.name,
                categoryId: itemToUpdate.category.id,
                vendorId: itemToUpdate.vendor.id,
                sizes: [
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c1',
                        packageId: packages[0].id,
                        unit: 'lb',
                        measureAmount: 0,
                        cost: 10.99,
                    }),
                ],
            },
        );

        const errors = await validator.validateDto(dto, itemToUpdate.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', id: 'c1' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'measureAmount',
            ]),
        );
    });

    it('fail validate update: nestedCreateInventoryItemSizeDto errors: cost with value 0', async () => {
        const itemToUpdate = await loadItem(items[0].id);
        if (!itemToUpdate.category || !itemToUpdate.vendor)
            throw new Error('item relations missing');

        const dto: UpdateInventoryItemDto = plainToInstance(
            UpdateInventoryItemDto,
            {
                name: itemToUpdate.name,
                categoryId: itemToUpdate.category.id,
                vendorId: itemToUpdate.vendor.id,
                sizes: [
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c1',
                        packageId: packages[0].id,
                        unit: 'lb',
                        measureAmount: 5,
                        cost: -1,
                    }),
                ],
            },
        );

        const errors = await validator.validateDto(dto, itemToUpdate.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'sizes', id: 'c1' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['cost']),
        );
    });

    describe('business partitioning', () => {
        const createDto = (overrides: Record<string, unknown>) =>
            plainToInstance(CreateInventoryItemDto, {
                businessId: business.id,
                name: `${P}-partition-item`,
                categoryId: categories[3].id,
                vendorId: vendors[0].id,
                sizes: [],
                ...overrides,
            });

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

        it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
            const dto = plainToInstance(UpdateInventoryItemDto, {
                businessId: otherBusiness.id,
            });
            const errors = await validator.validateDto(dto, items[0].id);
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
                    plainToInstance(NestedCreateInventoryItemSizeDto, {
                        createId: 'c1',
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
                [{ prop: 'sizes', id: 'c1' }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'package',
                ]),
            );
        });

        it("fail validate update: size's package changed to another business's", async () => {
            const itemToUpdate = await loadItem(items[2].id);
            const size = itemToUpdate.sizes[0];
            const dto = plainToInstance(UpdateInventoryItemDto, {
                sizes: [
                    plainToInstance(NestedUpdateInventoryItemSizeDto, {
                        id: size.id,
                        packageId: other.packages[1].id,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, itemToUpdate.id);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'sizes', id: size.id }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'package',
                ]),
            );
        });

        it("fail validate update: a size of another business's item", async () => {
            const foreignItem = await loadItem(other.items[0].id);
            const foreignSize = foreignItem.sizes[0];
            const dto = plainToInstance(UpdateInventoryItemDto, {
                sizes: [
                    plainToInstance(NestedUpdateInventoryItemSizeDto, {
                        id: foreignSize.id,
                        cost: 1,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, items[0].id);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'sizes', id: foreignSize.id }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
        });
    });
});
