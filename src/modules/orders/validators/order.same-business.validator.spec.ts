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
import { Tenant } from '../../tenants/entities/tenant.entity';
import { CreateOrderContainerItemDto } from '../dto/order-container-item/create-order-container-item.dto';
import { NestedCreateOrderContainerItemDto } from '../dto/order-container-item/nested-create-order-container-item.dto';
import { CreateOrderMenuItemDto } from '../dto/order-menu-item/create-order-menu-item.dto';
import { NestedCreateOrderMenuItemDto } from '../dto/order-menu-item/nested-create-order-menu-item.dto';
import { CreateOrderDto } from '../dto/order/create-order.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order } from '../entities/order.entity';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderContainerItemValidator } from './order-container-item.validator';
import { OrderMenuItemValidator } from './order-menu-item.validator';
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
    let orderItemValidator: OrderMenuItemValidator;
    let containerItemValidator: OrderContainerItemValidator;

    let businessRepo: Repository<Business>;
    let tenantRepo: Repository<Tenant>;
    let locationRepo: Repository<Location>;
    let categoryRepo: Repository<OrderCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let menuItemRepo: Repository<MenuItem>;
    let lineRepo: Repository<MenuItemContainerItem>;
    let orderRepo: Repository<Order>;
    let orderItemRepo: Repository<OrderMenuItem>;

    let cakeShop: Business;
    let petsi: Business;
    let tenant: Tenant;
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
        overrides: Partial<CreateOrderDto> = {},
        items: NestedCreateOrderMenuItemDto[] = [singleLine(cake)],
    ) =>
        plainToInstance(CreateOrderDto, {
            recipient: `${P}-recipient`,
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            locationId: cakeLocation.id,
            categoryId: cake.category.id,
            orderedItems: items,
            ...overrides,
        });

    const singleLine = (f: CatalogFixture, createId = 'c1') =>
        plainToInstance(NestedCreateOrderMenuItemDto, {
            createId,
            menuItemId: f.single.id,
            sizeId: f.size.id,
            quantity: 1,
        });

    /** A Cake Shop container line holding `contained`'s single item. */
    const containerLine = (contained: CatalogFixture) =>
        plainToInstance(NestedCreateOrderMenuItemDto, {
            createId: 'c2',
            menuItemId: cake.container.id,
            sizeId: cake.size.id,
            quantity: 1,
            containerOrderMenuItems: [
                plainToInstance(NestedCreateOrderContainerItemDto, {
                    createId: 'cc1',
                    containedMenuItemId: contained.single.id,
                    containedItemSizeId: contained.size.id,
                    quantity: 2,
                }),
            ],
        });

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule();
        orderValidator = module.get(OrderValidator);
        orderItemValidator = module.get(OrderMenuItemValidator);
        containerItemValidator = module.get(OrderContainerItemValidator);

        businessRepo = module.get(getRepositoryToken(Business));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        locationRepo = module.get(getRepositoryToken(Location));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        lineRepo = module.get(getRepositoryToken(MenuItemContainerItem));
        orderRepo = module.get(getRepositoryToken(Order));
        orderItemRepo = module.get(getRepositoryToken(OrderMenuItem));

        cakeShop = await seedBusiness(businessRepo, P, 'cake-shop');
        petsi = await seedBusiness(businessRepo, P, 'petsi');
        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-subdomain`,
        });
        cakeLocation = await seedLocation(
            locationRepo,
            P,
            cakeShop,
            tenant,
            'cake-location',
        );
        cake = await seedCatalog(cakeShop.id, 'cake');
        foreign = await seedCatalog(petsi.id, 'petsi');
    });

    afterAll(async () => {
        await deleteCatalog(foreign);
        await deleteCatalog(cake);
        await locationRepo.delete(cakeLocation.id);
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete([petsi.id, cakeShop.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** A stored Cake Shop order with one single line, for standalone checks. */
    async function seedCakeOrder(): Promise<{
        order: Order;
        line: OrderMenuItem;
    }> {
        const order = await orderRepo.save({
            recipient: `${P}-stored`,
            fulfillmentDate: new Date(),
            fulfillmentType: 'pickup',
            isFrozen: false,
            locationId: cakeLocation.id,
            category: cake.category,
        } as Order);
        testCtx.addCleanupFunction(async () => {
            await orderRepo.delete(order.id);
        });
        const line = await orderItemRepo.save({
            parentOrder: order,
            menuItem: cake.container,
            size: cake.size,
            quantity: 1,
            locationId: cakeLocation.id,
        } as OrderMenuItem);
        testCtx.addCleanupFunction(async () => {
            await orderItemRepo.delete(line.id);
        });
        return { order, line };
    }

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
        const path = [{ prop: 'orderedItems', id: 'c1' }];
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
            { prop: 'orderedItems', id: 'c2' },
            { prop: 'containerOrderMenuItems', id: 'cc1' },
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

    it('order item → menu item (standalone create): compares against the parent order location', async () => {
        const { order } = await seedCakeOrder();
        const dto = plainToInstance(CreateOrderMenuItemDto, {
            parentOrderId: order.id,
            menuItemId: foreign.single.id,
            sizeId: foreign.size.id,
            quantity: 1,
        });
        const errors = await orderItemValidator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 2);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'menuItem',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'size',
            ]),
        );
    });

    it('order container item → menu item (standalone create): compares against the parent line location', async () => {
        const { line } = await seedCakeOrder();
        const dto = plainToInstance(CreateOrderContainerItemDto, {
            parentOrderMenuItemId: line.id,
            containedMenuItemId: foreign.single.id,
            containedItemSizeId: foreign.size.id,
            quantity: 2,
        });
        const errors = await containerItemValidator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 2);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'containedMenuItem',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'containedItemSize',
            ]),
        );
    });
});
