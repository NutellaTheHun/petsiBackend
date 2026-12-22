import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorCode,
    expectValidationErrorPayload,
    expectValidationErrorSize,
    findValidationErrors,
} from '../../../common/validation/validation-error';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { OrderContainerItemRowDto } from '../dto/order-container-item/order-container-item-row.dto';
import { OrderMenuItemRowDto } from '../dto/order-menu-item/order-menu-item-row.dto';
import { OrderDto } from '../dto/order/order.dto';
import { RecurringOrderScheduleDto } from '../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order } from '../entities/order.entity';
import { orderMenuItemToRowDto } from '../utils/entity-transformers/order-menu-item.dto.transformer';
import {
    ORDER_DTO_RELATIONS,
    orderToDto,
} from '../utils/entity-transformers/order.dto.transformer';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { newOrderDto, OrderTestingUtil } from '../utils/order-testing.util';
import { OrderValidator } from './order.validator';

const P = `t${Date.now()}`;

describe('order validator', () => {
    let testingUtil: OrderTestingUtil;
    let testCtx: DatabaseTestContext;

    let validator: OrderValidator;

    let orderRepo: Repository<Order>;
    let categoryRepo: Repository<OrderCategory>;
    let orderMenuItemRepo: Repository<OrderMenuItem>;
    let menuItemRepo: Repository<MenuItem>;
    let sizeRepo: Repository<MenuItemSize>;
    let menuItemContainerItemRepo: Repository<MenuItemContainerItem>;
    let menuItemCategoryRepo: Repository<MenuItemCategory>;

    let categories: OrderCategory[];
    let orders: Order[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let containerLines: MenuItemContainerItem[];
    let orderMenuItems: OrderMenuItem[];
    let menuItemCategories: MenuItemCategory[];
    let menuItemSizes: MenuItemSize[];
    let fixtureLocationId: number;

    /**
     * The full DTO echoing `order`, with `merge` on top. Rows in
     * `merge.orderedItems` come first (indexes 0..n-1), followed by the
     * stored items echoed; a merged row without contained items gets `[]`.
     */
    const updateDtoOf = (
        order: Order,
        merge: Omit<Partial<OrderDto>, 'orderedItems'> & {
            orderedItems?: Partial<OrderMenuItemRowDto>[];
        } = {},
    ): OrderDto => {
        const { orderedItems, ...rest } = merge;
        return orderToDto(
            order,
            orderedItems
                ? {
                      ...rest,
                      orderedItems: [
                          ...orderedItems.map((row) =>
                              plainToInstance(OrderMenuItemRowDto, {
                                  ...row,
                                  containerOrderMenuItems:
                                      row.containerOrderMenuItems ?? [],
                              }),
                          ),
                          ...order.orderedItems.map((item) =>
                              orderMenuItemToRowDto(item),
                          ),
                      ],
                  }
                : rest,
        );
    };

    const linesFor = (menuItemId: number, sizeId: number) =>
        containerLines.filter(
            (l) =>
                l.parentMenuItem.id === menuItemId &&
                l.parentItemSize.id === sizeId,
        );

    // orders[0] and orders[1] already carry seeded container lines (see seedOrderMenuItems);
    // update tests use orders[2], which only has plain single-item lines, to avoid collisions
    // with the fixedContainerItems[0]/varContainerItems[0] combos used below.
    const loadOrder = async (): Promise<Order> => {
        return await orderRepo.findOneOrFail({
            where: { id: orders[2].id },
            relations: ORDER_DTO_RELATIONS,
        });
    };

    const getNonDuplicateMenuItems = (
        order: Order,
        numberOfItems: number,
        itemType: string = MENU_ITEM_TYPES.SINGLE,
    ) => {
        const pool =
            itemType === MENU_ITEM_TYPES.SINGLE
                ? singleItems
                : [...fixedContainerItems, ...varContainerItems];
        const currentOrderItems = new Set<string>(
            order.orderedItems.map(
                (item) => `${item.menuItem.id}:${item.size?.id}`,
            ),
        );
        const results: { itemId: number; sizeId: number }[] = [];
        for (const item of pool) {
            for (const size of item.sizes) {
                const combination = `${item.id}:${size.id}`;
                if (!currentOrderItems.has(combination)) {
                    results.push({ itemId: item.id, sizeId: size.id });
                    if (results.length >= numberOfItems) {
                        return results;
                    }
                }
            }
        }
        return results;
    };

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule();
        testingUtil = module.get<OrderTestingUtil>(OrderTestingUtil);

        validator = module.get<OrderValidator>(OrderValidator);

        orderRepo = module.get(getRepositoryToken(Order));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        orderMenuItemRepo = module.get(getRepositoryToken(OrderMenuItem));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        menuItemContainerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        menuItemCategoryRepo = module.get(getRepositoryToken(MenuItemCategory));

        ({
            categories,
            orders,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            containerLines,
            orderMenuItems,
            menuItemCategories,
            menuItemSizes,
        } = await testingUtil.seedOrderMenuItems(P));
        fixtureLocationId = await testingUtil.getDefaultLocationId();
    });

    afterAll(async () => {
        await orderMenuItemRepo.delete(orderMenuItems.map((i) => i.id));
        await orderRepo.delete(orders.map((o) => o.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await menuItemContainerItemRepo.delete(containerLines.map((l) => l.id));
        await menuItemRepo.delete(
            [...singleItems, ...fixedContainerItems, ...varContainerItems].map(
                (i) => i.id,
            ),
        );
        await sizeRepo.delete(menuItemSizes.map((s) => s.id));
        await menuItemCategoryRepo.delete(menuItemCategories.map((c) => c.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    // Create Validation Tests
    it('successfully validate create: no validation errors', async () => {
        const category = categories[0];
        const singleMenuItem = singleItems[0];
        const anotherMenuItem = singleItems[1];
        const containerMenuItem = fixedContainerItems[0];
        const containerSize = containerMenuItem.sizes[0];

        const validContainerMenuItems = linesFor(
            containerMenuItem.id,
            containerSize.id,
        );
        const containedItem = validContainerMenuItems[0].containedMenuItem;
        const containedItemSize = validContainerMenuItems[0].containedItemSize;

        const containedItem2 = validContainerMenuItems[1].containedMenuItem;
        const containedItemSize2 = validContainerMenuItems[1].containedItemSize;

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 2,
                }),
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: anotherMenuItem.id,
                    sizeId: anotherMenuItem.sizes[0].id,
                    quantity: 3,
                }),
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: anotherMenuItem.id,
                    sizeId: anotherMenuItem.sizes[1].id,
                    quantity: 4,
                }),
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 2,
                        }),
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem2.id,
                            containedItemSizeId: containedItemSize2.id,
                            quantity: 3,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: a recurrence schedule value error is reported under recurrenceSchedule', async () => {
        const singleMenuItem = singleItems[0];
        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: categories[0].id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 1,
                }),
            ],
            recurrenceSchedule: plainToInstance(RecurringOrderScheduleDto, {
                frequency: 'WEEKLY',
                interval: 0,
                startDate: new Date(),
            }),
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'recurrenceSchedule' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'interval',
            ]),
        );
    });

    it('fail validate create: order for delivery must have a delivery address', async () => {
        const category = categories[0];
        const singleMenuItem = singleItems[0];

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'delivery',
            phoneNumber: '1234567890',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 2,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                'deliveryAddress',
            ]),
        );
    });

    it('fail validate create: order for delivery must have a phone number', async () => {
        const category = categories[0];
        const singleMenuItem = singleItems[0];

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'delivery',
            deliveryAddress: '123 Main St',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 2,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                'phoneNumber',
            ]),
        );
    });

    it('fail validate create: duplicate ordered items', async () => {
        const category = categories[0];
        const singleMenuItem = singleItems[0];

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 2,
                }),
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 3,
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
                ['orderedItems'],
                [0, 1],
            ),
        );
    });

    // Validate Create: Invalid contained item

    it('fail validate create: nested orderedItems validator errors: contained item size not valid', async () => {
        const category = categories[0];
        const containerMenuItem = fixedContainerItems[1];
        const containerSize = containerMenuItem.sizes[0];
        const lines = linesFor(containerMenuItem.id, containerSize.id);
        const containedItem = lines[0].containedMenuItem;
        const allSizes = await sizeRepo.find();
        const invalidSize = allSizes.find(
            (s) => !containedItem.sizes?.some((cs) => cs.id === s.id),
        );
        if (!invalidSize) {
            throw new Error('invalid size not found');
        }
        const invalidSizeId = invalidSize.id;

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: invalidSizeId,
                            quantity: 2,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        const path = [
            { prop: 'orderedItems', index: 0 },
            { prop: 'containerOrderMenuItems', index: 0 },
        ];
        const errs = errors ? findValidationErrors(errors, path) : null;
        expect(errs).not.toBeNull();

        const expectedA = createValidationErrorPayload(
            'INVALID_REFERENCE',
            undefined,
            ['containedItemSize'],
        );
        const expectedB = createValidationErrorPayload(
            'INVALID_REFERENCE',
            undefined,
            ['containedMenuItem'],
        );
        const arr = errs as any[];
        const matches =
            arr.some((e) => JSON.stringify(e) === JSON.stringify(expectedA)) ||
            arr.some((e) => JSON.stringify(e) === JSON.stringify(expectedB));
        expect(matches).toBe(true);
    });

    it('fail validate create: nested orderedItems validator errors: quantity with value 0', async () => {
        const category = categories[0];
        const singleMenuItem = singleItems[0];

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 0,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    it('fail validate create: errors are reported at the failing row index only', async () => {
        const [first, second] = singleItems;
        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: categories[0].id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: first.id,
                    sizeId: first.sizes[0].id,
                    quantity: 1,
                }),
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: second.id,
                    sizeId: second.sizes[0].id,
                    quantity: 0,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 1 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
        expect(
            findValidationErrors(errors, [{ prop: 'orderedItems', index: 0 }]),
        ).toBeNull();
    });

    it("fail validate create: a size that isn't the menu item's", async () => {
        const single = singleItems[0];
        const foreignSize = fixedContainerItems[0].sizes[0];
        expect(single.sizes.map((s) => s.id)).not.toContain(foreignSize.id);

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: categories[0].id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: single.id,
                    sizeId: foreignSize.id,
                    quantity: 1,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorCode(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            'INVALID_REFERENCE',
        );
    });

    it('fail validate create: a nonexistent menu item with a real size is one REFERENCE_NOT_FOUND on menuItem', async () => {
        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: categories[0].id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: 9_999_999,
                    sizeId: singleItems[0].sizes[0].id,
                    quantity: 1,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'menuItem',
            ]),
        );
    });

    it('fail validate create: a contained item that is a container', async () => {
        const containerMenuItem = fixedContainerItems[0];
        const containerSize = containerMenuItem.sizes[0];
        const otherContainer = fixedContainerItems[1];

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: categories[0].id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: otherContainer.id,
                            containedItemSizeId: otherContainer.sizes[0].id,
                            quantity: 1,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorPayload(
            errors,
            [
                { prop: 'orderedItems', index: 0 },
                { prop: 'containerOrderMenuItems', index: 0 },
            ],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'containedMenuItem',
            ]),
        );
    });

    it('fail validate create: nested orderedItems validator errors: parent with variable max amount and quantity not equal to variable max amount', async () => {
        const category = categories[0];
        const containerMenuItem = varContainerItems[0];
        if (!containerMenuItem.variableMaxAmount) {
            throw new Error(
                'container menu item does not have variableMaxAmount',
            );
        }
        const containerSize = containerMenuItem.sizes[0];
        const lines = linesFor(containerMenuItem.id, containerSize.id);
        const containedItem = lines[0].containedMenuItem;
        const containedItemSize = lines[0].containedItemSize;

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: containerMenuItem.variableMaxAmount + 1,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'containerOrderMenuItems',
            ]),
        );
    });

    it('fail validate create: nested orderedItems validator errors: duplicate container item', async () => {
        const category = categories[0];
        const containerMenuItem = fixedContainerItems[0];
        const containerSize = containerMenuItem.sizes[0];
        const lines = linesFor(containerMenuItem.id, containerSize.id);
        const containedItem = lines[0].containedMenuItem;
        const containedItemSize = lines[0].containedItemSize;

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 2,
                        }),
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 3,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['containerOrderMenuItems'],
                [0, 1],
            ),
        );
    });

    it('fail validate create: nested orderedItems validator errors: nested orderContainerItem validator errors: quantity with value 0', async () => {
        const category = categories[0];
        const containerMenuItem = fixedContainerItems[0];
        const containerSize = containerMenuItem.sizes[0];
        const lines = linesFor(containerMenuItem.id, containerSize.id);
        const containedItem = lines[0].containedMenuItem;
        const containedItemSize = lines[0].containedItemSize;

        const dto = newOrderDto({
            locationId: fixtureLocationId,
            recipient: 'John Doe',
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            categoryId: category.id,
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 0,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [
                { prop: 'orderedItems', index: 0 },
                { prop: 'containerOrderMenuItems', index: 0 },
            ],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update: no validation errors', async () => {
        const orderToUpdate = await loadOrder();

        const singleMenuItem = singleItems[6];
        const newCategory = categories[0];

        const containerMenuItem = fixedContainerItems[0];
        const containerSize = containerMenuItem.sizes[0];
        const validContainerMenuItems = linesFor(
            containerMenuItem.id,
            containerSize.id,
        );
        const containedItem = validContainerMenuItems[0].containedMenuItem;
        const containedItemSize = validContainerMenuItems[0].containedItemSize;

        const containedItem2 = validContainerMenuItems[1].containedMenuItem;
        const containedItemSize2 = validContainerMenuItems[1].containedItemSize;

        const dto = updateDtoOf(orderToUpdate, {
            fulfillmentContactName: 'Updated Contact Name',
            email: 'updated@example.com',
            isFrozen: false,
            recipient: 'Updated Recipient',
            fulfillmentDate: new Date(),
            fulfillmentType: 'delivery',
            deliveryAddress: '123 Main St',
            phoneNumber: '1234567890',
            categoryId: newCategory.id,
            note: 'Updated Note',
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.id,
                    sizeId: singleMenuItem.sizes[0].id,
                    quantity: 3,
                    containerOrderMenuItems: [],
                }),
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 2,
                        }),
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem2.id,
                            containedItemSizeId: containedItemSize2.id,
                            quantity: 3,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: locationId cannot change', async () => {
        const orderToUpdate = await loadOrder();

        const dto = updateDtoOf(orderToUpdate, {
            locationId: orderToUpdate.locationId + 1,
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'locationId',
            ]),
        );
    });

    it('successfully validate update: an echoed locationId passes', async () => {
        const orderToUpdate = await loadOrder();

        const dto = orderToDto(orderToUpdate, { note: `${P}-same-location` });

        expect(dto.locationId).toBe(orderToUpdate.locationId);
        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expect(errors).toBeNull();
    });

    it('successfully validate update: a delivery order that echoes its stored address and phone passes', async () => {
        const stored = await orderRepo.save(
            orderRepo.create({
                recipient: `${P}-delivery-echo`,
                fulfillmentDate: new Date(),
                fulfillmentType: 'delivery',
                deliveryAddress: '1 Main St',
                phoneNumber: '555-0100',
                isFrozen: false,
                category: categories[0],
                locationId: fixtureLocationId,
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await orderRepo.delete(stored.id);
        });
        const loaded = await orderRepo.findOneOrFail({
            where: { id: stored.id },
            relations: ORDER_DTO_RELATIONS,
        });

        // only the note changes; the address and phone are sent back as stored
        const dto = orderToDto(loaded, { note: `${P}-delivery-note` });
        const errors = await validator.validateDto(dto, loaded.id, loaded);
        expect(errors).toBeNull();
    });

    it('fail validate update: order for delivery must have a delivery address', async () => {
        const orderToUpdate = await loadOrder();

        const dto = updateDtoOf(orderToUpdate, {
            fulfillmentType: 'delivery',
            phoneNumber: '1234567890',
            deliveryAddress: null,
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                'deliveryAddress',
            ]),
        );
    });

    it('fail validate update: order for delivery must have a phone number', async () => {
        const orderToUpdate = await loadOrder();

        const dto = updateDtoOf(orderToUpdate, {
            fulfillmentType: 'delivery',
            deliveryAddress: '123 Main St',
            phoneNumber: null,
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                'phoneNumber',
            ]),
        );
    });

    it('fail validate update: duplicate ordered items', async () => {
        const orderToUpdate = await loadOrder();

        const duplicateItem = orderToUpdate.orderedItems[0];

        const dto = updateDtoOf(orderToUpdate, {
            orderedItems: [
                {
                    menuItemId: duplicateItem.menuItem.id,
                    sizeId: duplicateItem.size?.id ?? 0,
                    quantity: duplicateItem.quantity,
                    containerOrderMenuItems: [],
                },
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            // the merged row is at 0, the echoed duplicate right after it
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['orderedItems'],
                [0, 1],
            ),
        );
    });

    it('fail validate update: nested orderedItems validator errors: contained item size not valid', async () => {
        const orderToUpdate = await loadOrder();
        const validContainerMenuItem = getNonDuplicateMenuItems(
            orderToUpdate,
            1,
            MENU_ITEM_TYPES.CONTAINER,
        );
        const containerMenuItem = validContainerMenuItem[0];

        const validContainerMenuItems = linesFor(
            containerMenuItem.itemId,
            containerMenuItem.sizeId,
        );
        const containedItem = validContainerMenuItems[0].containedMenuItem;
        const containedItemSize = validContainerMenuItems[0].containedItemSize;
        const invalidSize = containedItem.sizes.find(
            (s) => s.id !== containedItemSize.id,
        );
        if (!invalidSize) {
            throw new Error('invalid size not found');
        }

        const dto = updateDtoOf(orderToUpdate, {
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.itemId,
                    sizeId: containerMenuItem.sizeId,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: invalidSize.id,
                            quantity: 2,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [
                { prop: 'orderedItems', index: 0 },
                { prop: 'containerOrderMenuItems', index: 0 },
            ],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'containedItemSize',
            ]),
        );
    });

    it('fail validate update: nested orderedItems validator errors: quantity with value 0', async () => {
        const orderToUpdate = await loadOrder();
        const validMenuItem = getNonDuplicateMenuItems(
            orderToUpdate,
            1,
            MENU_ITEM_TYPES.SINGLE,
        );
        const singleMenuItem = validMenuItem[0];

        const dto = updateDtoOf(orderToUpdate, {
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: singleMenuItem.itemId,
                    sizeId: singleMenuItem.sizeId,
                    quantity: 0,
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    it('fail validate update: nested orderedItems validator errors: parent with variable max amount and quantity not equal to variable max amount', async () => {
        const orderToUpdate = await loadOrder();
        const containerMenuItem = varContainerItems[0];
        if (!containerMenuItem.variableMaxAmount) {
            throw new Error(
                'container menu item variable max amount not found',
            );
        }
        const containerSize = containerMenuItem.sizes[0];
        const validContainerMenuItems = linesFor(
            containerMenuItem.id,
            containerSize.id,
        );
        const containedItem = validContainerMenuItems[0].containedMenuItem;
        const containedItemSize = validContainerMenuItems[0].containedItemSize;

        const dto = updateDtoOf(orderToUpdate, {
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.id,
                    sizeId: containerSize.id,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: containerMenuItem.variableMaxAmount + 1,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'containerOrderMenuItems',
            ]),
        );
    });

    it('fail validate update: nested orderedItems validator errors: duplicate container item', async () => {
        const orderToUpdate = await loadOrder();
        const validContainerMenuItem = getNonDuplicateMenuItems(
            orderToUpdate,
            1,
            MENU_ITEM_TYPES.CONTAINER,
        );
        const containerMenuItem = validContainerMenuItem[0];
        const validContainerMenuItems = linesFor(
            containerMenuItem.itemId,
            containerMenuItem.sizeId,
        );
        const containedItem = validContainerMenuItems[0].containedMenuItem;
        const containedItemSize = validContainerMenuItems[0].containedItemSize;

        const dto = updateDtoOf(orderToUpdate, {
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.itemId,
                    sizeId: containerMenuItem.sizeId,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 2,
                        }),
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 3,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'orderedItems', index: 0 }],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                undefined,
                ['containerOrderMenuItems'],
                [0, 1],
            ),
        );
    });

    it('fail validate update: nested orderedItems validator errors: nested orderContainerItem validator errors: contained item size not valid', async () => {
        const orderToUpdate = await loadOrder();
        const validContainerMenuItem = getNonDuplicateMenuItems(
            orderToUpdate,
            1,
            MENU_ITEM_TYPES.CONTAINER,
        );
        const containerMenuItem = validContainerMenuItem[0];
        const validContainerMenuItems = linesFor(
            containerMenuItem.itemId,
            containerMenuItem.sizeId,
        );
        const containedItem = validContainerMenuItems[0].containedMenuItem;
        const containedItemSize = validContainerMenuItems[0].containedItemSize;
        const invalidSize = containedItem.sizes.find(
            (s) => s.id !== containedItemSize.id,
        );
        if (!invalidSize) {
            throw new Error('invalid size not found');
        }

        const dto = updateDtoOf(orderToUpdate, {
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.itemId,
                    sizeId: containerMenuItem.sizeId,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: invalidSize.id,
                            quantity: 2,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [
                { prop: 'orderedItems', index: 0 },
                { prop: 'containerOrderMenuItems', index: 0 },
            ],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'containedItemSize',
            ]),
        );
    });

    it('fail validate update: nested orderedItems validator errors: nested orderContainerItem validator errors: quantity with value 0', async () => {
        const orderToUpdate = await loadOrder();
        const validContainerMenuItem = getNonDuplicateMenuItems(
            orderToUpdate,
            1,
            MENU_ITEM_TYPES.CONTAINER,
        );
        const containerMenuItem = validContainerMenuItem[0];
        const validContainerMenuItems = linesFor(
            containerMenuItem.itemId,
            containerMenuItem.sizeId,
        );
        const containedItem = validContainerMenuItems[0].containedMenuItem;
        const containedItemSize = validContainerMenuItems[0].containedItemSize;

        const dto = updateDtoOf(orderToUpdate, {
            orderedItems: [
                plainToInstance(OrderMenuItemRowDto, {
                    menuItemId: containerMenuItem.itemId,
                    sizeId: containerMenuItem.sizeId,
                    quantity: 1,
                    containerOrderMenuItems: [
                        plainToInstance(OrderContainerItemRowDto, {
                            containedMenuItemId: containedItem.id,
                            containedItemSizeId: containedItemSize.id,
                            quantity: 0,
                        }),
                    ],
                }),
            ],
        });

        const errors = await validator.validateDto(
            dto,
            orderToUpdate.id,
            orderToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [
                { prop: 'orderedItems', index: 0 },
                { prop: 'containerOrderMenuItems', index: 0 },
            ],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'quantity',
            ]),
        );
    });

    describe('row ids', () => {
        const itemOf = (orderId: number, container = false) =>
            orderMenuItems.find(
                (i) =>
                    i.parentOrder.id === orderId &&
                    (i.containerOrderMenuItems?.length ?? 0) > 0 === container,
            )!;

        it('fail validate update: an ordered item id that does not exist is INVALID_REFERENCE at its index', async () => {
            const orderToUpdate = await loadOrder();
            const template = orderToUpdate.orderedItems[0];

            const dto = updateDtoOf(orderToUpdate, {
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        id: 9_999_999,
                        menuItemId: template.menuItem.id,
                        sizeId: template.size?.id,
                        quantity: 1,
                    }),
                ],
            });

            const errors = await validator.validateDto(
                dto,
                orderToUpdate.id,
                orderToUpdate,
            );
            expectValidationErrorPayload(
                errors,
                [{ prop: 'orderedItems', index: 0 }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
        });

        it('fail validate update: an ordered item id of another order is INVALID_REFERENCE at its index', async () => {
            const orderToUpdate = await loadOrder();
            const foreign = itemOf(orders[0].id);

            const dto = updateDtoOf(orderToUpdate, {
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        id: foreign.id,
                        menuItemId: foreign.menuItem.id,
                        sizeId: foreign.size?.id,
                        quantity: foreign.quantity,
                    }),
                ],
            });

            const errors = await validator.validateDto(
                dto,
                orderToUpdate.id,
                orderToUpdate,
            );
            expectValidationErrorPayload(
                errors,
                [{ prop: 'orderedItems', index: 0 }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
            // the order's own items (echoed after it) are its children and pass
            orderToUpdate.orderedItems.forEach((_own, i) => {
                expect(
                    findValidationErrors(errors, [
                        { prop: 'orderedItems', index: i + 1 },
                    ]),
                ).toBeNull();
            });
        });

        it('fail validate create: a row id is INCONSISTENT_STATE at its index', async () => {
            const foreign = itemOf(orders[0].id);

            const dto = newOrderDto({
                locationId: fixtureLocationId,
                recipient: 'John Doe',
                fulfillmentDate: new Date(),
                fulfillmentType: 'pickup',
                categoryId: categories[0].id,
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        id: foreign.id,
                        menuItemId: foreign.menuItem.id,
                        sizeId: foreign.size?.id,
                        quantity: foreign.quantity,
                    }),
                ],
            });

            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorPayload(
                errors,
                [{ prop: 'orderedItems', index: 0 }],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'id',
                ]),
            );
        });

        it('fail validate update: a contained item id of another ordered item is INVALID_REFERENCE at both indexes', async () => {
            // orders[0] and orders[1] each carry one container line with container children
            const order = await orderRepo.findOneOrFail({
                where: { id: orders[0].id },
                relations: ORDER_DTO_RELATIONS,
            });
            const containerLine = order.orderedItems.find(
                (i) => (i.containerOrderMenuItems?.length ?? 0) > 0,
            )!;
            const foreignChild = itemOf(orders[1].id, true)
                .containerOrderMenuItems![0];

            const dto = orderToDto(order);
            const lineIndex = dto.orderedItems.findIndex(
                (i) => i.id === containerLine.id,
            );
            const line = dto.orderedItems[lineIndex];
            line.containerOrderMenuItems.push(
                plainToInstance(OrderContainerItemRowDto, {
                    id: foreignChild.id,
                    containedMenuItemId: foreignChild.containedMenuItem.id,
                    containedItemSizeId: foreignChild.containedItemSize.id,
                    quantity: foreignChild.quantity,
                }),
            );

            const errors = await validator.validateDto(dto, order.id, order);
            expectValidationErrorPayload(
                errors,
                [
                    { prop: 'orderedItems', index: lineIndex },
                    {
                        prop: 'containerOrderMenuItems',
                        index: line.containerOrderMenuItems.length - 1,
                    },
                ],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
        });

        it('fail validate update: a contained row id on a new ordered item is INCONSISTENT_STATE', async () => {
            const order = await loadOrder();
            const foreignChild = itemOf(orders[1].id, true)
                .containerOrderMenuItems![0];
            const containerItem = itemOf(orders[1].id, true);

            const dto = updateDtoOf(order, {
                orderedItems: [
                    plainToInstance(OrderMenuItemRowDto, {
                        menuItemId: containerItem.menuItem.id,
                        sizeId: containerItem.size?.id,
                        quantity: 1,
                        containerOrderMenuItems: [
                            plainToInstance(OrderContainerItemRowDto, {
                                id: foreignChild.id,
                                containedMenuItemId:
                                    foreignChild.containedMenuItem.id,
                                containedItemSizeId:
                                    foreignChild.containedItemSize.id,
                                quantity: foreignChild.quantity,
                            }),
                        ],
                    }),
                ],
            });

            const errors = await validator.validateDto(dto, order.id, order);
            expectValidationErrorPayload(
                errors,
                [
                    { prop: 'orderedItems', index: 0 },
                    { prop: 'containerOrderMenuItems', index: 0 },
                ],
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'id',
                ]),
            );
        });
    });
});
