import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order } from '../entities/order.entity';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderTestingUtil } from '../utils/order-testing.util';
import { OrderMenuItemService } from './order-menu-item.service';

const P = `t${Date.now()}`;

describe('order menu item service', () => {
    let orderItemService: OrderMenuItemService;
    let testingUtil: OrderTestingUtil;
    let testCtx: DatabaseTestContext;
    let orderMenuItemRepo: Repository<OrderMenuItem>;
    let orderRepo: Repository<Order>;
    let categoryRepo: Repository<OrderCategory>;
    let menuItemRepo: Repository<MenuItem>;
    let menuItemContainerItemRepo: Repository<MenuItemContainerItem>;
    let menuItemCategoryRepo: Repository<MenuItemCategory>;
    let menuItemSizeRepo: Repository<MenuItemSize>;

    let categories: OrderCategory[];
    let orders: Order[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let containerLines: MenuItemContainerItem[];
    let orderMenuItems: OrderMenuItem[];
    let menuItemCategories: MenuItemCategory[];
    let menuItemSizes: MenuItemSize[];
    let requestContext: TestRequestContextService;
    let fixtureLocationId: number;

    const setAdminContext = () =>
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });

    beforeAll(async () => {
        const module: TestingModule = await getOrdersTestingModule();
        testingUtil = module.get<OrderTestingUtil>(OrderTestingUtil);
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        orderItemService =
            module.get<OrderMenuItemService>(OrderMenuItemService);
        orderMenuItemRepo = module.get(getRepositoryToken(OrderMenuItem));
        orderRepo = module.get(getRepositoryToken(Order));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        menuItemContainerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        menuItemCategoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        menuItemSizeRepo = module.get(getRepositoryToken(MenuItemSize));
        fixtureLocationId = await testingUtil.getDefaultLocationId();
        setAdminContext();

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
        await menuItemSizeRepo.delete(menuItemSizes.map((s) => s.id));
        await menuItemCategoryRepo.delete(menuItemCategories.map((c) => c.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        setAdminContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    // test findAll()
    it('should find seeded order menu item in findAll results', async () => {
        const serviceResult = await orderItemService.findAll({ limit: 100 });
        expect(serviceResult).not.toBeNull();
        const found = serviceResult?.items.find(
            (i) => i.id === orderMenuItems[0].id,
        );
        expect(found).toBeDefined();
    });

    // test findOne()
    it('should find one order menu item with relations', async () => {
        const oi = orderMenuItems[0];
        const serviceResult = await orderItemService.findOne(oi.id, [
            'parentOrder',
            'menuItem',
            'containerOrderMenuItems',
        ]);
        expect(serviceResult).not.toBeNull();
        expect(serviceResult?.id).toEqual(oi.id);
        expect(serviceResult?.parentOrder).toBeDefined();
        expect(serviceResult?.menuItem).toBeDefined();
        expect(Array.isArray(serviceResult?.containerOrderMenuItems)).toBe(
            true,
        );
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(orderItemService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    // test findAll() with filter by parentOrder
    it('should find all order menu items with filter by parentOrder', async () => {
        const order = await orderRepo.findOneOrFail({
            where: { id: orders[0].id },
            relations: ['orderedItems'],
        });

        const serviceResult = await orderItemService.findAll({
            filters: [`parentOrder=${order.id}`],
            limit: 100,
        });
        expect(serviceResult).not.toBeNull();
        expect(serviceResult?.items.length).toEqual(order.orderedItems.length);
    });

    describe('location scoping (inherited from LocationScopedReadServiceBase)', () => {
        it('findOne returns the row to a non-owner assigned to its location', async () => {
            requestContext.setContext({
                isOwner: false,
                locations: [{ locationId: fixtureLocationId, roles: [] }],
            });
            const result = await orderItemService.findOne(orderMenuItems[0].id);
            expect(result.id).toBe(orderMenuItems[0].id);
        });

        it("findOne rejects a non-admin caller not assigned to the item's location, isOwner bypasses that check", async () => {
            requestContext.setContext({
                isOwner: false,
                locations: [],
            });
            await expect(
                orderItemService.findOne(orderMenuItems[0].id),
            ).rejects.toThrow(NotFoundException);

            setAdminContext();
            const result = await orderItemService.findOne(orderMenuItems[0].id);
            expect(result.id).toBe(orderMenuItems[0].id);
        });
    });
});
