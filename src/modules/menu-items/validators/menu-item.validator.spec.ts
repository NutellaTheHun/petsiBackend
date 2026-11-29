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
import {
    DynamicPropertyConfig,
    HolderEntityType,
    ValueType,
} from '../../dynamic-properties/entities/dynamic-property-config.entity';
import { MenuItemContainerItemRowDto } from '../dto/menu-item-container-item/menu-item-container-item-row.dto';
import { MenuItemDto } from '../dto/menu-item/menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemDynamicPropertyValue } from '../entities/menu-item-dynamic-property-value.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';
import { menuItemToDto } from '../utils/entity-transformers/menu-item.dto.transfomer';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';
import { MenuItemValidator } from './menu-item.validator';

const P = `t${Date.now()}`;

describe('menu item validator', () => {
    let testingUtil: MenuItemTestingUtil;
    let testCtx: DatabaseTestContext;
    let validator: MenuItemValidator;

    let itemRepo: Repository<MenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let containerItemRepo: Repository<MenuItemContainerItem>;
    let configRepo: Repository<DynamicPropertyConfig>;
    let dynPropValueRepo: Repository<MenuItemDynamicPropertyValue>;

    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let containerLines: MenuItemContainerItem[];
    let businessRepo: Repository<Business>;

    let business: Business;
    /** A second business, for per-business uniqueness and same-business edges. */
    let otherBusiness: Business;
    let other: Awaited<ReturnType<MenuItemTestingUtil['seedItems']>>;

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        validator = module.get<MenuItemValidator>(MenuItemValidator);
        itemRepo = module.get(getRepositoryToken(MenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        containerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        configRepo = module.get(getRepositoryToken(DynamicPropertyConfig));
        dynPropValueRepo = module.get(
            getRepositoryToken(MenuItemDynamicPropertyValue),
        );

        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');

        ({
            categories,
            sizes,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            containerLines,
        } = await testingUtil.seedContainerLines(P, business.id));
        other = await testingUtil.seedItems(`${P}-other`, otherBusiness.id);
    });

    afterAll(async () => {
        await containerItemRepo.delete(containerLines.map((l) => l.id));
        await itemRepo.delete([
            ...fixedContainerItems.map((i) => i.id),
            ...varContainerItems.map((i) => i.id),
            ...singleItems.map((i) => i.id),
            ...other.fixedContainerItems.map((i) => i.id),
            ...other.varContainerItems.map((i) => i.id),
            ...other.singleItems.map((i) => i.id),
        ]);
        await categoryRepo.delete(
            [...categories, ...other.categories].map((c) => c.id),
        );
        await sizeRepo.delete([...sizes, ...other.sizes].map((s) => s.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** A full create DTO: `fields` over empty arrays and `null` nullables. */
    const full = (fields: Record<string, unknown>) =>
        plainToInstance(MenuItemDto, {
            businessId: business.id,
            categoryId: null,
            variableMaxAmount: null,
            containerMenuItems: [],
            dynamicProperties: [],
            ...fields,
        });

    /** The stored item as `ServiceBase.update` loads it (the validator's `stored`). */
    const loadItem = (id: number) =>
        itemRepo.findOneOrFail({
            where: { id },
            relations: [
                'category',
                'sizes',
                'containerMenuItems',
                'containerMenuItems.containedMenuItem',
                'containerMenuItems.containedItemSize',
                'containerMenuItems.parentItemSize',
                'dynamicPropertyValues',
                'dynamicPropertyValues.config',
            ],
        });

    /** The full DTO echoing `stored`, with `fields` replaced. */
    const updateOf = (stored: MenuItem, fields: Record<string, unknown>) =>
        menuItemToDto(stored, fields);

    it('successfully validate create: no validation errors', async () => {
        const category = categories[0];
        const containedItem1 = singleItems[0];
        const containedItem2 = singleItems[1];

        const dto = full({
            businessId: business.id,
            name: `${P}-new-container`,
            type: MENU_ITEM_TYPES.CONTAINER,
            categoryId: category.id,
            sizeIds: sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem1.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 2,
                    parentItemSizeId: sizes[0].id,
                }),
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem2.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 3,
                    parentItemSizeId: sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto = full({
            businessId: business.id,
            name: singleItems[0].name,
            type: MENU_ITEM_TYPES.SINGLE,
            categoryId: null,
            sizeIds: [sizes[0].id],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate create: containerMenuItems and not set to type container', async () => {
        const containedItem = singleItems[0];

        const dto = full({
            businessId: business.id,
            name: `${P}-new-item`,
            type: MENU_ITEM_TYPES.SINGLE,
            sizeIds: sizes.map((s) => s.id),
            categoryId: null,
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 2,
                    parentItemSizeId: sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'type',
            ]),
        );
    });

    it('fail validate create: variableMaxAmount with value 0', async () => {
        const dto = full({
            businessId: business.id,
            name: `${P}-new-item`,
            type: MENU_ITEM_TYPES.CONTAINER,
            sizeIds: sizes.map((s) => s.id),
            categoryId: null,
            variableMaxAmount: 0,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'variableMaxAmount',
            ]),
        );
    });

    it('fail validate create: containerMenuItems errors: duplicate container item', async () => {
        const containedItem = singleItems[0];

        const dto = full({
            businessId: business.id,
            name: `${P}-new-container`,
            type: MENU_ITEM_TYPES.CONTAINER,
            sizeIds: sizes.map((s) => s.id),
            categoryId: null,
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 2,
                    parentItemSizeId: sizes[0].id,
                }),
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 3,
                    parentItemSizeId: sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['containerMenuItems'],
                [0, 1],
            ),
        );
    });

    it('fail validate create: nested containerMenuItems validator errors: contained item not of type single', async () => {
        const containerItem = fixedContainerItems[0];

        const dto = full({
            businessId: business.id,
            name: `${P}-new-container`,
            type: MENU_ITEM_TYPES.CONTAINER,
            categoryId: null,
            sizeIds: sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containerItem.id,
                    containedItemSizeId: sizes[2].id,
                    quantity: 2,
                    parentItemSizeId: sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'type',
            ]),
        );
    });

    it('fail validate create: nested containerMenuItems validator errors: contained item size not valid', async () => {
        const containedItem = singleItems[0];
        // singleItems[0] has sizes[0] and sizes[1]; sizes[2] is invalid
        const invalidSize = sizes[2];

        const dto = full({
            businessId: business.id,
            name: `${P}-new-container`,
            type: MENU_ITEM_TYPES.CONTAINER,
            categoryId: null,
            sizeIds: sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: invalidSize.id,
                    quantity: 2,
                    parentItemSizeId: sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'containedItemSize',
            ]),
        );
    });

    it('fail validate create: nested containerMenuItems validator errors: quantity with value 0', async () => {
        const containedItem = singleItems[0];

        const dto = full({
            businessId: business.id,
            name: `${P}-new-container`,
            type: MENU_ITEM_TYPES.CONTAINER,
            categoryId: null,
            sizeIds: sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 0,
                    parentItemSizeId: sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    it('successfully validate update with no validation errors', async () => {
        // varContainerItems[1] = container_d which has containerLines with singleItems[2] and singleItems[3]
        const itemToUpdate = await loadItem(varContainerItems[1].id);
        if (!itemToUpdate.containerMenuItems?.length) {
            throw new Error('item container menu items not found');
        }
        const containedItem = singleItems[0];

        const dto = updateOf(itemToUpdate, {
            name: `${P}-updated-container`,
            type: MENU_ITEM_TYPES.CONTAINER,
            categoryId: categories[0].id,
            variableMaxAmount: 6,
            sizeIds: itemToUpdate.sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    id: itemToUpdate.containerMenuItems[0].id,
                    parentItemSizeId:
                        itemToUpdate.containerMenuItems[0].parentItemSize.id,
                    quantity: 6,
                    containedMenuItemId:
                        itemToUpdate.containerMenuItems[0].containedMenuItem.id,
                    containedItemSizeId:
                        itemToUpdate.containerMenuItems[0].containedItemSize.id,
                }),
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 6,
                    parentItemSizeId: itemToUpdate.sizes[0].id,
                }),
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
        const itemToUpdate = await loadItem(singleItems[0].id);
        const dto = menuItemToDto(itemToUpdate, {
            name: singleItems[1].name,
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
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: containerMenuItems and not set to type container', async () => {
        const singleItem = await loadItem(singleItems[0].id);
        const containedItem = singleItems[1];

        const dto = menuItemToDto(singleItem, {
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 2,
                    parentItemSizeId: singleItem.sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            singleItem.id,
            singleItem,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'type',
            ]),
        );
    });

    it('fail validate update: containerMenuItems errors: duplicate container item', async () => {
        const containerItem = await loadItem(fixedContainerItems[0].id);
        const containedItem = singleItems[0];

        const dto = updateOf(containerItem, {
            name: containerItem.name,
            type: containerItem.type,
            categoryId: containerItem.category?.id ?? null,
            sizeIds: containerItem.sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 2,
                    parentItemSizeId: containerItem.sizes[0].id,
                }),
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 3,
                    parentItemSizeId: containerItem.sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            containerItem.id,
            containerItem,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['containerMenuItems'],
                [0, 1],
            ),
        );
    });

    it('fail validate update: nested containerMenuItems validator errors: contained item not of type single', async () => {
        const containerItem = await loadItem(fixedContainerItems[1].id);
        const anotherContainer = fixedContainerItems[0];

        const dto = updateOf(containerItem, {
            name: containerItem.name,
            type: containerItem.type,
            categoryId: containerItem.category?.id ?? null,
            sizeIds: containerItem.sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: anotherContainer.id,
                    containedItemSizeId: sizes[2].id,
                    quantity: 2,
                    parentItemSizeId: containerItem.sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            containerItem.id,
            containerItem,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'type',
            ]),
        );
    });

    it('fail validate update: nested containerMenuItems validator errors: contained item size not valid', async () => {
        const containerItem = await loadItem(fixedContainerItems[0].id);
        const containedItem = singleItems[0];
        // singleItems[0] has sizes[0] and sizes[1]; sizes[2] is invalid
        const invalidSize = sizes[2];

        const dto = updateOf(containerItem, {
            name: containerItem.name,
            type: containerItem.type,
            categoryId: containerItem.category?.id ?? null,
            sizeIds: containerItem.sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: invalidSize.id,
                    quantity: 2,
                    parentItemSizeId: containerItem.sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            containerItem.id,
            containerItem,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'containedItemSize',
            ]),
        );
    });

    it('fail validate update: nested containerMenuItems validator errors: quantity with value 0', async () => {
        const containerItem = await loadItem(fixedContainerItems[0].id);
        const containedItem = singleItems[0];

        const dto = updateOf(containerItem, {
            name: containerItem.name,
            type: containerItem.type,
            categoryId: containerItem.category?.id ?? null,
            sizeIds: containerItem.sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: 0,
                    parentItemSizeId: containerItem.sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            containerItem.id,
            containerItem,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    it('fail validate update: nested containerMenuItems validator errors: parent with variable max amount and quantity not equal to variable max amount', async () => {
        const varContainer = await loadItem(varContainerItems[0].id);
        if (!varContainer.variableMaxAmount)
            throw new Error('variable max amount not found');

        const containedItem = singleItems[0];

        const dto = updateOf(varContainer, {
            name: varContainer.name,
            type: varContainer.type,
            categoryId: varContainer.category?.id ?? null,
            variableMaxAmount: varContainer.variableMaxAmount,
            sizeIds: varContainer.sizes.map((s) => s.id),
            containerMenuItems: [
                plainToInstance(MenuItemContainerItemRowDto, {
                    containedMenuItemId: containedItem.id,
                    containedItemSizeId: sizes[0].id,
                    quantity: varContainer.variableMaxAmount + 1,
                    parentItemSizeId: varContainer.sizes[0].id,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            varContainer.id,
            varContainer,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'containerMenuItems', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    it('successfully validate create: valid dynamicProperties entry passes validation', async () => {
        const config = await configRepo.save({
            holderEntityType: HolderEntityType.MenuItem,
            holderCategory: null,
            propertyName: `${P}-test-filepath-prop`,
            valueType: ValueType.Filepath,
            valueEntityType: null,
            valueEntityCategory: null,
        });
        testCtx.addCleanupFunction(async () => {
            await configRepo.delete(config.id);
        });

        const dto = full({
            businessId: business.id,
            name: `${P}-new-item-with-dp`,
            type: MENU_ITEM_TYPES.SINGLE,
            categoryId: null,
            sizeIds: [sizes[0].id],
            dynamicProperties: [
                { configId: config.id, value: '/path/to/file' },
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: dynamicProperties unknown configId returns validation error', async () => {
        const dto = full({
            businessId: business.id,
            name: `${P}-unknown-config-item`,
            type: MENU_ITEM_TYPES.SINGLE,
            categoryId: null,
            sizeIds: [sizes[0].id],
            dynamicProperties: [{ configId: 999999, value: null }],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'dynamicProperties', index: 0 }],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'configId',
            ]),
        );
    });

    it('fail validate create: config holderCategoryId does not match menuItem category', async () => {
        const catA = categories[0];
        const catB = categories[1];

        const config = await configRepo.save({
            holderEntityType: HolderEntityType.MenuItem,
            holderCategory: catA,
            propertyName: `${P}-test-category-scoped-prop`,
            valueType: ValueType.Filepath,
            valueEntityType: null,
            valueEntityCategory: null,
        });
        testCtx.addCleanupFunction(async () => {
            await configRepo.delete(config.id);
        });

        const dto = full({
            businessId: business.id,
            name: `${P}-category-mismatch-item`,
            type: MENU_ITEM_TYPES.SINGLE,
            categoryId: catB.id,
            sizeIds: [sizes[0].id],
            dynamicProperties: [{ configId: config.id, value: '/path/file' }],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'dynamicProperties', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'configId',
            ]),
        );
    });

    it('fail validate create: value entity does not belong to required valueEntityCategoryId', async () => {
        const catA = categories[0];
        const catB = categories[1];

        const valueItem = await itemRepo.findOneOrFail({
            where: { category: { id: catB.id } },
        });

        const config = await configRepo.save({
            holderEntityType: HolderEntityType.MenuItem,
            holderCategory: null,
            propertyName: `${P}-test-entity-ref-prop`,
            valueType: ValueType.EntityReference,
            valueEntityType: 'menuItem',
            valueEntityCategory: catA,
        });
        testCtx.addCleanupFunction(async () => {
            await configRepo.delete(config.id);
        });

        const dto = full({
            businessId: business.id,
            name: `${P}-value-cat-mismatch`,
            type: MENU_ITEM_TYPES.SINGLE,
            categoryId: null,
            sizeIds: [sizes[0].id],
            dynamicProperties: [
                { configId: config.id, value: String(valueItem.id) },
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'dynamicProperties', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'value',
            ]),
        );
    });

    it('fail validate update: changing categoryId when stale dynamic property value rows exist', async () => {
        const catA = categories[0];
        const catB = categories[1];

        const menuItem = await itemRepo.findOneOrFail({
            where: { category: { id: catA.id }, type: MENU_ITEM_TYPES.SINGLE },
        });

        const config = await configRepo.save({
            holderEntityType: HolderEntityType.MenuItem,
            holderCategory: catA,
            propertyName: `${P}-test-stale-guard-prop`,
            valueType: ValueType.Filepath,
            valueEntityType: null,
            valueEntityCategory: null,
        });
        testCtx.addCleanupFunction(async () => {
            await configRepo.delete(config.id);
        });

        const dpValue = await dynPropValueRepo.save({
            menuItem: { id: menuItem.id },
            config: { id: config.id },
            valueText: '/some/file',
            valueEntity: null,
        });
        testCtx.addCleanupFunction(async () => {
            await dynPropValueRepo.delete(dpValue.id);
        });

        const stored = await loadItem(menuItem.id);
        // the echo keeps the category-scoped value while changing the category
        const dto = updateOf(stored, { categoryId: catB.id });

        const errors = await validator.validateDto(dto, stored.id, stored);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                'categoryId',
            ]),
        );

        // leaving the stale value out in the same request passes
        const cleared = updateOf(stored, {
            categoryId: catB.id,
            dynamicProperties: [],
        });
        expect(
            await validator.validateDto(cleared, stored.id, stored),
        ).toBeNull();
    });

    describe('container line rows (errors at the row index)', () => {
        const row = (fields: Partial<MenuItemContainerItemRowDto>) =>
            plainToInstance(MenuItemContainerItemRowDto, {
                parentItemSizeId: sizes[2].id,
                containedMenuItemId: singleItems[0].id,
                containedItemSizeId: sizes[0].id,
                quantity: 1,
                ...fields,
            });

        /** Validates the stored item's echo as a container with `rows` as its lines. */
        const validateLines = async (id: number, rows: object[]) => {
            const stored = await loadItem(id);
            return validator.validateDto(
                updateOf(stored, {
                    type: MENU_ITEM_TYPES.CONTAINER,
                    containerMenuItems: rows,
                }),
                id,
                stored,
            );
        };

        it('fail validate create: a row id is INCONSISTENT_STATE at its index', async () => {
            const dto = full({
                businessId: business.id,
                name: `${P}-row-id-on-create`,
                type: MENU_ITEM_TYPES.CONTAINER,
                sizeIds: [sizes[2].id],
                containerMenuItems: [
                    row({}),
                    row({
                        id: containerLines[0].id,
                        containedMenuItemId: singleItems[1].id,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'containerMenuItems', index: 1 }],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'id',
                ]),
            );
        });

        it("fail validate update: another menu item's line id is INVALID_REFERENCE at its index", async () => {
            const container = fixedContainerItems[0];
            const own = containerLines.filter(
                (l) => l.parentMenuItem.id === container.id,
            );
            const foreign = containerLines.find(
                (l) => l.parentMenuItem.id !== container.id,
            )!;
            const errors = await validateLines(container.id, [
                row({
                    id: own[0].id,
                    parentItemSizeId: own[0].parentItemSize.id,
                    containedMenuItemId: own[0].containedMenuItem.id,
                    containedItemSizeId: own[0].containedItemSize.id,
                }),
                row({
                    id: foreign.id,
                    containedMenuItemId: singleItems[4].id,
                }),
            ]);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'containerMenuItems', index: 1 }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
        });

        it('fail validate update: a parent size outside the menu item sizes is INVALID_REFERENCE', async () => {
            const container = fixedContainerItems[1];
            const errors = await validateLines(container.id, [
                row({ containedMenuItemId: singleItems[4].id }),
                // fixed containers have sizes[2] and sizes[3]
                row({
                    parentItemSizeId: sizes[0].id,
                    containedMenuItemId: singleItems[5].id,
                }),
            ]);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'containerMenuItems', index: 1 }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'parentItemSize',
                ]),
            );
        });

        it('fail validate update: a line containing the menu item itself is INCONSISTENT_STATE', async () => {
            // a single turned container, containing itself
            const item = singleItems[5];
            const errors = await validateLines(item.id, [
                row({
                    parentItemSizeId: sizes[0].id,
                    containedMenuItemId: item.id,
                }),
            ]);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'containerMenuItems', index: 0 }],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'containedMenuItem',
                ]),
            );
        });
    });

    describe('business partitioning', () => {
        const createDto = (overrides: Record<string, unknown>) =>
            full({
                businessId: business.id,
                name: `${P}-partition-item`,
                type: MENU_ITEM_TYPES.SINGLE,
                categoryId: categories[0].id,
                sizeIds: [sizes[0].id],
                ...overrides,
            });

        it('successfully validate create: same name in another business', async () => {
            const dto = createDto({
                businessId: otherBusiness.id,
                name: singleItems[0].name,
                categoryId: other.categories[0].id,
                sizeIds: [other.sizes[0].id],
            });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });

        it('fail validate create: businessId missing', async () => {
            const dto = createDto({ businessId: undefined });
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
            const stored = await loadItem(singleItems[0].id);
            const errors = await validator.validateDto(
                updateOf(stored, {}),
                stored.id,
                stored,
            );
            expect(errors).toBeNull();
        });

        it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
            const stored = await loadItem(singleItems[0].id);
            const dto = updateOf(stored, { businessId: otherBusiness.id });
            const errors = await validator.validateDto(dto, stored.id, stored);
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
            const dto = createDto({ categoryId: other.categories[0].id });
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

        it('fail validate create: size from another business', async () => {
            const dto = createDto({
                sizeIds: [sizes[0].id, other.sizes[0].id],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'sizes',
                ]),
            );
        });

        it('fail validate create: container line contained item from another business', async () => {
            // The foreign item doesn't have the line's size either, so
            // enforceValidSize adds INVALID_REFERENCE on containedItemSize.
            const dto = createDto({
                type: MENU_ITEM_TYPES.CONTAINER,
                containerMenuItems: [
                    plainToInstance(MenuItemContainerItemRowDto, {
                        containedMenuItemId: other.singleItems[0].id,
                        containedItemSizeId: sizes[0].id,
                        quantity: 1,
                        parentItemSizeId: sizes[0].id,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 2);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'containerMenuItems', index: 0 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'containedMenuItem',
                ]),
            );
        });

        it('fail validate update: container line contained size from another business', async () => {
            // The foreign size isn't one of the contained item's sizes either,
            // so enforceValidSize adds INVALID_REFERENCE on containedItemSize.
            const container = await loadItem(fixedContainerItems[0].id);
            const dto = updateOf(container, {
                containerMenuItems: [
                    plainToInstance(MenuItemContainerItemRowDto, {
                        containedMenuItemId: singleItems[4].id,
                        containedItemSizeId: other.sizes[0].id,
                        quantity: 1,
                        parentItemSizeId: container.sizes[0].id,
                    }),
                ],
            });
            const errors = await validator.validateDto(
                dto,
                container.id,
                container,
            );
            expectValidationErrorSize(errors, 2);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'containerMenuItems', index: 0 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'containedItemSize',
                ]),
            );
        });
    });
});
