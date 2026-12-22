import { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { DatabaseTestContext } from '../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../test/mocks/test-request-context.service';
import { InventoryAreaCountService } from '../inventory-areas/services/inventory-area-count.service';
import { InventoryAreaItemService } from '../inventory-areas/services/inventory-area-item.service';
import { InventoryAreaService } from '../inventory-areas/services/inventory-area.service';
import { InventoryItemCategoryService } from '../inventory-items/services/inventory-item-category.service';
import { InventoryItemPackageService } from '../inventory-items/services/inventory-item-package.service';
import { InventoryItemSizeService } from '../inventory-items/services/inventory-item-size.service';
import { InventoryItemVendorService } from '../inventory-items/services/inventory-item-vendor.service';
import { InventoryItemService } from '../inventory-items/services/inventory-item.service';
import { LabelTypeService } from '../labels/services/label-type.service';
import { LabelService } from '../labels/services/label.service';
import { MenuItemCategoryService } from '../menu-items/services/menu-item-category.service';
import { MenuItemContainerItemService } from '../menu-items/services/menu-item-container-item.service';
import { MenuItemSizeService } from '../menu-items/services/menu-item-size.service';
import { MenuItemService } from '../menu-items/services/menu-item.service';
import { OrderCategoryService } from '../orders/services/order-category.service';
import { OrderContainerItemService } from '../orders/services/order-container-item.service';
import { OrderMenuItemService } from '../orders/services/order-menu-item.service';
import { OrderService } from '../orders/services/order.service';
import { RecipeCategoryService } from '../recipes/services/recipe-category.service';
import { RecipeIngredientService } from '../recipes/services/recipe-ingredient.service';
import { RecipeSubCategoryService } from '../recipes/services/recipe-sub-category.service';
import { RecipeService } from '../recipes/services/recipe.service';
import { RequestContextService } from '../request-context/RequestContextService';
import { RoleService } from '../roles/services/role.service';
import { TemplateMenuItemService } from '../templates/services/template-menu-item.service';
import { TemplateService } from '../templates/services/template.service';
import { UserService } from '../users/services/user.service';
import { isPassHashMatch } from '../auth/utils/hash';
import { User } from '../users/entities/user.entities';
import { getSeedTestingModule } from './seed-testing.module';
import { SeedService } from './seed.service';

describe('Seed Service', () => {
    let seedService: SeedService;
    let textContext: DatabaseTestContext;
    let dataSource: DataSource;

    let inventoryAreaCountService: InventoryAreaCountService;
    let inventoryAreaItemService: InventoryAreaItemService;
    let inventoryAreaService: InventoryAreaService;
    let requestContext: TestRequestContextService;

    let inventoryItemService: InventoryItemService;
    let inventoryItemCategoryService: InventoryItemCategoryService;
    let inventoryItemPackageService: InventoryItemPackageService;
    let inventoryItemVendorService: InventoryItemVendorService;
    let inventoryItemSizeService: InventoryItemSizeService;

    let labelService: LabelService;
    let labelTypeService: LabelTypeService;

    let menuItemService: MenuItemService;
    let menuItemCategoryService: MenuItemCategoryService;
    let menuItemContainerItemService: MenuItemContainerItemService;
    let menuItemSizeService: MenuItemSizeService;

    let orderService: OrderService;
    let orderCategoryService: OrderCategoryService;
    let orderContainerItemService: OrderContainerItemService;
    let orderMenuItemService: OrderMenuItemService;

    let recipeService: RecipeService;
    let recipeCategoryService: RecipeCategoryService;
    let recipeIngredientService: RecipeIngredientService;
    let recipeSubCategoryService: RecipeSubCategoryService;

    let roleService: RoleService;

    let templateService: TemplateService;
    let templateMenuItemService: TemplateMenuItemService;

    let userService: UserService;

    beforeAll(async () => {
        const module: TestingModule = await getSeedTestingModule();
        seedService = module.get<SeedService>(SeedService);
        textContext = new DatabaseTestContext();
        dataSource = module.get(DataSource);

        // Inventory Area
        inventoryAreaCountService = module.get<InventoryAreaCountService>(
            InventoryAreaCountService,
        );
        inventoryAreaItemService = module.get<InventoryAreaItemService>(
            InventoryAreaItemService,
        );
        inventoryAreaService =
            module.get<InventoryAreaService>(InventoryAreaService);
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        // Inventory Item
        inventoryItemService =
            module.get<InventoryItemService>(InventoryItemService);
        inventoryItemCategoryService = module.get<InventoryItemCategoryService>(
            InventoryItemCategoryService,
        );
        inventoryItemPackageService = module.get<InventoryItemPackageService>(
            InventoryItemPackageService,
        );
        inventoryItemVendorService = module.get<InventoryItemVendorService>(
            InventoryItemVendorService,
        );
        inventoryItemSizeService = module.get<InventoryItemSizeService>(
            InventoryItemSizeService,
        );

        // Label
        labelService = module.get<LabelService>(LabelService);
        labelTypeService = module.get<LabelTypeService>(LabelTypeService);

        // Menu Item
        menuItemService = module.get<MenuItemService>(MenuItemService);
        menuItemCategoryService = module.get<MenuItemCategoryService>(
            MenuItemCategoryService,
        );
        menuItemContainerItemService = module.get<MenuItemContainerItemService>(
            MenuItemContainerItemService,
        );
        menuItemSizeService =
            module.get<MenuItemSizeService>(MenuItemSizeService);

        // Order
        orderService = module.get<OrderService>(OrderService);
        orderCategoryService =
            module.get<OrderCategoryService>(OrderCategoryService);
        orderContainerItemService = module.get<OrderContainerItemService>(
            OrderContainerItemService,
        );
        orderMenuItemService =
            module.get<OrderMenuItemService>(OrderMenuItemService);

        // Recipe
        recipeService = module.get<RecipeService>(RecipeService);
        recipeCategoryService = module.get<RecipeCategoryService>(
            RecipeCategoryService,
        );
        recipeIngredientService = module.get<RecipeIngredientService>(
            RecipeIngredientService,
        );
        recipeSubCategoryService = module.get<RecipeSubCategoryService>(
            RecipeSubCategoryService,
        );

        // Role
        roleService = module.get<RoleService>(RoleService);

        // Template
        templateService = module.get<TemplateService>(TemplateService);
        templateMenuItemService = module.get<TemplateMenuItemService>(
            TemplateMenuItemService,
        );

        // user
        userService = module.get<UserService>(UserService);
    });

    afterAll(async () => {
        await textContext.executeCleanupFunctions();
    });

    it('should be defined', () => {
        expect(seedService).toBeDefined();
    });

    /*it('should seed the database', async () => {
    await seedService.seedRolesAndUsers();

    const roles = await roleService.findAll();
    expect(roles.items.length).toEqual(3);

    const users = await userServce.findAll();
    expect(users.items.length).toEqual(1);
  });*/

    it('should seed the entire database', async () => {
        await seedService.seedTestDb(textContext);

        // inventory areas — InventoryAreaService/InventoryAreaCountService/
        // InventoryAreaItemService are location-scoped
        // (LocationScopedServiceBase) — read as the owner so findAll sees
        // every location's seeded rows.
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });

        const invAreaCounts = await inventoryAreaCountService.findAll();
        expect(invAreaCounts.items.length).toBeGreaterThan(0);

        const invAreaItemCounts = await inventoryAreaItemService.findAll();
        expect(invAreaItemCounts.items.length).toBeGreaterThan(0);

        const invAreas = await inventoryAreaService.findAll();
        expect(invAreas.items.length).toBeGreaterThan(0);

        // inventory items — business-partitioned, so findAll spans businesses
        // with no request context.
        const invItems = await inventoryItemService.findAll();
        expect(invItems.items.length).toBeGreaterThan(0);

        const invCategories = await inventoryItemCategoryService.findAll();
        expect(invCategories.items.length).toBeGreaterThan(0);

        const invPackages = await inventoryItemPackageService.findAll();
        expect(invPackages.items.length).toBeGreaterThan(0);

        const invVendors = await inventoryItemVendorService.findAll();
        expect(invVendors.items.length).toBeGreaterThan(0);

        const invSizes = await inventoryItemSizeService.findAll();
        expect(invSizes.items.length).toBeGreaterThan(0);

        // labels — business-partitioned (labels via their menu item); findAll
        // spans every business.
        const labels = await labelService.findAll();
        expect(labels.items.length).toBeGreaterThan(0);

        const labelTypes = await labelTypeService.findAll();
        expect(labelTypes.items.length).toBeGreaterThan(0);

        // Menu Items — business-partitioned; findAll spans every business.
        const menuItems = await menuItemService.findAll();
        expect(menuItems.items.length).toBeGreaterThan(0);

        const menuCategories = await menuItemCategoryService.findAll();
        expect(menuCategories.items.length).toBeGreaterThan(0);

        const menuContainerItems = await menuItemContainerItemService.findAll();
        expect(menuContainerItems.items.length).toBeGreaterThan(0);

        // container options/rules are not currently seeded (legacy feature removed)

        const menuSizes = await menuItemSizeService.findAll();
        expect(menuSizes.items.length).toBeGreaterThan(0);

        // Orders — Order/OrderMenuItem/OrderContainerItem are location-scoped
        // (LocationScopedServiceBase); read as the owner so findAll sees every
        // seeded row. OrderCategory is business-partitioned and unscoped.
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });
        const orders = await orderService.findAll();
        expect(orders.items.length).toBeGreaterThan(0);

        const orderCategories = await orderCategoryService.findAll();
        expect(orderCategories.items.length).toBeGreaterThan(0);

        const orderContainerItems = await orderContainerItemService.findAll();
        expect(orderContainerItems.items.length).toBeGreaterThan(0);

        const orderMenuItems = await orderMenuItemService.findAll();
        expect(orderMenuItems.items.length).toBeGreaterThan(0);

        // Recipes — business-partitioned, so findAll spans businesses.
        const recipes = await recipeService.findAll();
        expect(recipes.items.length).toBeGreaterThan(0);

        const recipeCategories = await recipeCategoryService.findAll();
        expect(recipeCategories.items.length).toBeGreaterThan(0);

        const recipeIngredients = await recipeIngredientService.findAll();
        expect(recipeIngredients.items.length).toBeGreaterThan(0);

        const recipeSubCategories = await recipeSubCategoryService.findAll();
        expect(recipeSubCategories.items.length).toBeGreaterThan(0);

        // Templates — business-partitioned; findAll spans every business.
        const templates = await templateService.findAll();
        expect(templates.items.length).toBeGreaterThan(0);

        const templateItems = await templateMenuItemService.findAll();
        expect(templateItems.items.length).toBeGreaterThan(0);

        // Users and roles are global; read as the owner.
        requestContext.setContext({
            isOwner: true,
            locations: [],
        });

        // Businesses: Petsi Pies and Cake Shop, each with a location
        const seeded = await seedService.getSeedFixtureLocation();
        expect(seeded.businesses.map((b) => b.name)).toEqual([
            SeedService.SEED_BUSINESSES.petsiPies.business,
            SeedService.SEED_BUSINESSES.cakeShop.business,
        ]);
        seeded.businesses.forEach((business, i) => {
            expect(seeded.locations[i].businessId).toBe(business.id);
        });

        // Owner, via the owner bootstrap
        const owner = await userService.findByName('admin');
        expect(owner?.isOwner).toBe(true);

        // Roles
        const roles = await roleService.findAll();
        expect(roles.items.length).toBeGreaterThan(0);

        // Users
        const users = await userService.findAll();
        expect(users.items.length).toBeGreaterThan(0);

        // Manager and staff passwords are stored hashed, so both can log in.
        const userRepo = dataSource.getRepository(User);
        for (const name of ['manager', 'staff']) {
            const user = await userRepo.findOneByOrFail({ name });
            expect(await isPassHashMatch(name, user.password)).toBe(true);
        }

        // Re-running the seed against a seeded database is safe: it
        // succeeds and creates no rows in any table.
        const countsAfterFirstRun = await countRowsPerTable(dataSource);
        expect(
            countsAfterFirstRun[
                dataSource.getMetadata(invItems.items[0].constructor).tablePath
            ],
        ).toBeGreaterThan(0);
        await seedService.seedTestDb(textContext);
        const countsAfterSecondRun = await countRowsPerTable(dataSource);
        expect(countsAfterSecondRun).toEqual(countsAfterFirstRun);
    });
});

/**
 * Row count of every table the data source maps (entity and junction tables),
 * keyed by table name.
 */
async function countRowsPerTable(
    dataSource: DataSource,
): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const meta of dataSource.entityMetadatas) {
        if (meta.tableType !== 'regular' && meta.tableType !== 'junction') {
            continue;
        }
        const rows: { count: string }[] = await dataSource.query(
            `SELECT COUNT(*) AS count FROM "${meta.tablePath}"`,
        );
        counts[meta.tablePath] = Number(rows[0].count);
    }
    return counts;
}
