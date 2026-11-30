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
import { Location } from '../../locations/entities/location.entity';
import { seedLocation } from '../../locations/utils/location-test.util';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { OrderContainerItemRowDto } from '../dto/order-container-item/order-container-item-row.dto';
import { OrderMenuItemRowDto } from '../dto/order-menu-item/order-menu-item-row.dto';
import { OrderDto } from '../dto/order/order.dto';
import { newOrderDto } from '../utils/order-testing.util';
import { OrderCategory } from '../entities/order-category.entity';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderValidator } from './order.validator';

const P = `t${Date.now()}`;

/** One business's catalog rows that an order can reference. */
interface CatalogFixture {
    category: OrderCategory;
    size: MenuItemSize;
    single: MenuItem;
    container: MenuItem;
    line: MenuItemContainerItem;
}

/**
 * Same-business edges on orders: an order's category, its items' menu items
 * and sizes, and its container items' contained items and sizes must be in
 * the business of the order's location. A Cake Shop location's order is
 * checked against Petsi rows.
 */
describe('order same-business edges', () => {
    let testCtx: DatabaseTestContext;

    let orderValidator: OrderValidator;

    let businessRepo: Repository<Business>;
    let locationRepo: Repository<Location>;
    let categoryRepo: Repository<OrderCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let menuItemRepo: Repository<MenuItem>;
    let lineRepo: Repository<MenuItemContainerItem>;

    let cakeShop: Business;
    let petsi: Business;
    let cakeLocation: Location;
    let cake: CatalogFixture;
    let foreign: CatalogFixture;

    async function seedCatalog(
        businessId: number,
        tag: string,
    ): Promise<CatalogFixture> {
        const category = await categoryRepo.save({
            businessId,
            name: `${P}-${tag}-order-cat`,
        });
        const size = await sizeRepo.save({
            businessId,
            name: `${P}-${tag}-size`,
        });
        const single = await menuItemRepo.save({
            businessId,
            name: `${P}-${tag}-single`,
            type: MENU_ITEM_TYPES.SINGLE,
            sizes: [size],
        });
        const container = await menuItemRepo.save({
            businessId,
            name: `${P}-${tag}-container`,
            type: MENU_ITEM_TYPES.CONTAINER,
            sizes: [size],
        });
        const line = await lineRepo.save({
            parentMenuItem: container,
            parentItemSize: size,
            containedMenuItem: single,
            containedItemSize: size,
            quantity: 2,
        });
        return { category, size, single, container, line };
    }

    async function deleteCatalog(f: CatalogFixture): Promise<void> {
        await lineRepo.delete(f.line.id);
        await menuItemRepo.delete([f.container.id, f.single.id]);
        await sizeRepo.delete(f.size.id);
        await categoryRepo.delete(f.category.id);
    }

    /** A Cake Shop location order; `items` replaces the default Cake Shop line. */
    const orderDto = (
        overrides: Partial<OrderDto> = {},
        items: OrderMenuItemRowDto[] = [singleLine(cake)],
    ) =>
        newOrderDto({
            recipient: `${P}-recipient`,
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            locationId: cakeLocation.id,
            categoryId: cake.category.id,
            orderedItems: items,
            ...overrides,
        });

    const singleLine = (f: CatalogFixture) =>
        plainToInstance(OrderMenuItemRowDto, {
            menuItemId: f.single.id,
            sizeId: f.size.id,
            quantity: 1,
            containerOrderMenuItems: [],
        });

    /** A Cake Shop container line holding `contained`'s single item. */
    const containerLine = (contained: CatalogFixture) =>
        plainToInstance(OrderMenuItemRowDto, {
            menuItemId: cake.container.id,
            sizeId: cake.size.id,
            quantity: 1,
            containerOrderMenuItems: [
                plainToInstance(OrderContainerItemRowDto, {
                    containedMenuItemId: contained.single.id,
                    containedItemSizeId: contained.size.id,
                    quantity: 2,
                }),
            ],
        });

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule();
        orderValidator = module.get(OrderValidator);

        businessRepo = module.get(getRepositoryToken(Business));
        locationRepo = module.get(getRepositoryToken(Location));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        lineRepo = module.get(getRepositoryToken(MenuItemContainerItem));

        cakeShop = await seedBusiness(businessRepo, P, 'cake-shop');
        petsi = await seedBusiness(businessRepo, P, 'petsi');

        cakeLocation = await seedLocation(
            locationRepo,
            P,
            cakeShop,
            'cake-location',
        );
        cake = await seedCatalog(cakeShop.id, 'cake');
        foreign = await seedCatalog(petsi.id, 'petsi');
    });

    afterAll(async () => {
        await deleteCatalog(foreign);
        await deleteCatalog(cake);
        await locationRepo.delete(cakeLocation.id);
        await businessRepo.delete([petsi.id, cakeShop.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('accepts a Cake Shop order with only Cake Shop references', async () => {
        const dto = orderDto({}, [singleLine(cake), containerLine(cake)]);
        const errors = await orderValidator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('order → order category: rejects a category of another business', async () => {
        const dto = orderDto({ categoryId: foreign.category.id });
        const errors = await orderValidator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'category',
            ]),
        );
    });

    it('order item → menu item: rejects a menu item and size of another business', async () => {
        const dto = orderDto({}, [singleLine(foreign)]);
        const errors = await orderValidator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 2);
        const path = [{ prop: 'orderedItems', index: 0 }];
        expectValidationErrorPayload(
            errors,
            path,
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'menuItem',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            path,
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'size',
            ]),
        );
    });

    it('order container item → menu item: rejects a contained item and size of another business', async () => {
        const dto = orderDto({}, [containerLine(foreign)]);
        const errors = await orderValidator.validateDto(dto, 'root');
        const path = [
            { prop: 'orderedItems', index: 0 },
            { prop: 'containerOrderMenuItems', index: 0 },
        ];
        expectValidationErrorPayload(
            errors,
            path,
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'containedMenuItem',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            path,
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'containedItemSize',
            ]),
        );
    });
});
