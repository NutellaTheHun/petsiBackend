import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../test/DatabaseTestContext';
import { Business } from '../businesses/entities/business.entity';
import { ensureBusiness } from '../businesses/utils/business-test.util';
import { InventoryAreaTestUtil } from '../inventory-areas/utils/inventory-area-test.util';
import { InventoryItemTestingUtil } from '../inventory-items/utils/inventory-item-testing.util';
import { LabelTestingUtil } from '../labels/utils/label-testing.util';
import { Location } from '../locations/entities/location.entity';
import { UserLocation } from '../locations/entities/user-location.entity';
import { MenuItemTestingUtil } from '../menu-items/utils/menu-item-testing.util';
import { OrderTestingUtil } from '../orders/utils/order-testing.util';
import { RecipeTestUtil } from '../recipes/utils/recipe-test.util';
import { Role } from '../roles/entities/role.entity';
import { Tenant } from '../tenants/entities/tenant.entity';
import { TemplateTestingUtil } from '../templates/utils/template-testing.util';
import { User } from '../users/entities/user.entities';
import { UserService } from '../users/services/user.service';
import { bootstrapOwner } from '../users/utils/bootstrap-owner';
import { RequestContextService } from '../request-context/RequestContextService';

export interface SeedFixture {
    tenant: Tenant;
    /** The Petsi Pies location; manager/staff roles are granted here. */
    location: Location;
    /** Petsi Pies, then Cake Shop. */
    businesses: Business[];
    /** One per business, same order as `businesses`. */
    locations: Location[];
}

@Injectable()
export class SeedService {
    constructor(
        private readonly configService: ConfigService,

        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
        @InjectRepository(Role)
        private readonly roleRepo: Repository<Role>,
        @InjectRepository(Tenant)
        private readonly tenantRepo: Repository<Tenant>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,
        @InjectRepository(UserLocation)
        private readonly userLocationRepo: Repository<UserLocation>,

        private readonly inventoryAreaTestUtil: InventoryAreaTestUtil,
        private readonly inventoryItemTestUtil: InventoryItemTestingUtil,
        private readonly labelTestUtil: LabelTestingUtil,
        private readonly menuItemTestUtil: MenuItemTestingUtil,
        private readonly orderTestUtil: OrderTestingUtil,
        private readonly recipeTestUtil: RecipeTestUtil,
        private readonly templateTestUtil: TemplateTestingUtil,
        private readonly userService: UserService,
        private readonly requestContext: RequestContextService,
    ) {}

    /**
     * The two businesses the owner runs and one location in each, all under
     * one fixture tenant (until tenancy goes). Idempotent: rows are found by
     * fixed name, so re-running the seed reuses them. `location` is the
     * Petsi Pies one, where the manager and staff accounts get their roles.
     */
    private static readonly SEED_TENANT_SUBDOMAIN =
        'seed-service-fixture-tenant';
    public static readonly SEED_BUSINESSES = {
        petsiPies: { business: 'Petsi Pies', location: 'Petsi Pies Downtown' },
        cakeShop: { business: 'Cake Shop', location: 'Cake Shop Main' },
    } as const;
    private seedFixtureLocation?: SeedFixture;
    public async getSeedFixtureLocation(): Promise<SeedFixture> {
        if (!this.seedFixtureLocation) {
            let tenant = await this.tenantRepo.findOne({
                where: { subdomain: SeedService.SEED_TENANT_SUBDOMAIN },
            });
            if (!tenant) {
                tenant = await this.tenantRepo.save({
                    name: 'Seed Service Fixture Tenant',
                    subdomain: SeedService.SEED_TENANT_SUBDOMAIN,
                });
            }

            const { petsiPies, cakeShop } = SeedService.SEED_BUSINESSES;
            const petsi = await this.ensureBusinessLocation(
                tenant,
                petsiPies.business,
                petsiPies.location,
            );
            const cake = await this.ensureBusinessLocation(
                tenant,
                cakeShop.business,
                cakeShop.location,
            );
            this.seedFixtureLocation = {
                tenant,
                location: petsi.location,
                businesses: [petsi.business, cake.business],
                locations: [petsi.location, cake.location],
            };
        }
        return this.seedFixtureLocation;
    }

    private async ensureBusinessLocation(
        tenant: Tenant,
        businessName: string,
        locationName: string,
    ): Promise<{ business: Business; location: Location }> {
        const business = await ensureBusiness(this.businessRepo, businessName);
        const location =
            (await this.locationRepo.findOne({
                where: { businessId: business.id, name: locationName },
            })) ??
            (await this.locationRepo.save({
                tenantId: tenant.id,
                businessId: business.id,
                name: locationName,
            }));
        return { business, location };
    }

    private async ensureUserLocation(
        tenantId: number,
        locationId: number,
        user: User,
        roleNames: string[],
    ): Promise<void> {
        const existing = await this.userLocationRepo.findOne({
            where: { tenantId, locationId, user: { id: user.id } },
        });
        if (existing) {
            return;
        }

        const roles = await this.roleRepo.find({
            where: { tenantId, name: In(roleNames) },
        });
        await this.userLocationRepo.save({ tenantId, locationId, user, roles });
    }

    async seedTestDb(inputCtx?: DatabaseTestContext) {
        const ctx = inputCtx ? inputCtx : new DatabaseTestContext();
        //const ctx: DatabaseTestContext = new DatabaseTestContext();

        await this.seedInventoryAreaModuleTestDb(ctx);
        await this.seedInventoryItemModuleTestDb(ctx);
        await this.seedLabelModuleTestDb(ctx);
        await this.seedMenuItemModuleTestDb(ctx);
        await this.seedOrdersModuleTestDb(ctx);
        await this.seedRecipeModuleTestDb(ctx);
        await this.seedTemplateModuleTestDb(ctx);
        await this.seedRoleModuleTestDb(ctx);
        await this.seedUserModuleTestDb(ctx);
    }

    // InventoryArea

    private async seedInventoryAreaModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedInventoryAreaTestDb(ctx);
        await this.seedInventoryAreaCountTestDb(ctx);
        await this.seedInventoryAreaItemTestDb(ctx);
    }

    private async seedInventoryAreaTestDb(ctx: DatabaseTestContext) {
        await this.inventoryAreaTestUtil.initInventoryAreaTestDatabase(ctx);
    }

    private async seedInventoryAreaCountTestDb(ctx: DatabaseTestContext) {
        await this.inventoryAreaTestUtil.initInventoryAreaCountTestDatabase(
            ctx,
        );
    }

    private async seedInventoryAreaItemTestDb(ctx: DatabaseTestContext) {
        await this.inventoryAreaTestUtil.initInventoryAreaItemCountTestDatabase(
            ctx,
        );
    }

    // Inventory item

    private async seedInventoryItemModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedInventoryItemCategoryTestDb(ctx);
        await this.seedInventoryItemPackageTestDb(ctx);
        await this.seedInventoryItemVendorTestDb(ctx);
        await this.seedInventoryItemTestDb(ctx);
        await this.seedInventoryItemSizeTestDb(ctx);
    }

    private async seedInventoryItemCategoryTestDb(ctx: DatabaseTestContext) {
        await this.inventoryItemTestUtil.initInventoryItemCategoryTestDatabase(
            ctx,
        );
    }

    private async seedInventoryItemPackageTestDb(ctx: DatabaseTestContext) {
        await this.inventoryItemTestUtil.initInventoryItemPackageTestDatabase(
            ctx,
        );
    }

    private async seedInventoryItemSizeTestDb(ctx: DatabaseTestContext) {
        await this.inventoryItemTestUtil.initInventoryItemSizeTestDatabase(ctx);
    }

    private async seedInventoryItemVendorTestDb(ctx: DatabaseTestContext) {
        await this.inventoryItemTestUtil.initInventoryItemVendorTestDatabase(
            ctx,
        );
    }

    private async seedInventoryItemTestDb(ctx: DatabaseTestContext) {
        await this.inventoryItemTestUtil.initInventoryItemTestDatabase(ctx);
    }

    // Label

    private async seedLabelModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedLabelTypeTestDb(ctx);
        await this.seedLabelTestDb(ctx);
    }

    private async seedLabelTestDb(ctx: DatabaseTestContext) {
        await this.labelTestUtil.initLabelTestDatabase(ctx);
    }

    private async seedLabelTypeTestDb(ctx: DatabaseTestContext) {
        await this.labelTestUtil.initLabelTypeTestDatabase(ctx);
    }

    // MenuItem

    private async seedMenuItemModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedMenuItemCategoryTestDb(ctx);
        await this.seedMenuItemSizeTestDb(ctx);
        await this.seedMenuItemTestDb(ctx);
        await this.seedMenuItemContainersTestDb(ctx);
    }

    private async seedMenuItemCategoryTestDb(ctx: DatabaseTestContext) {
        await this.menuItemTestUtil.initMenuItemCategoryTestDatabase(ctx);
    }

    //private async seedMenuItemContainerOptionsTestDb(ctx: DatabaseTestContext) {}
    //private async seedMenuItemContainerRulesTestDb(ctx: DatabaseTestContext) {}
    private async seedMenuItemContainersTestDb(ctx: DatabaseTestContext) {
        await this.menuItemTestUtil.initMenuItemContainerItemTestDatabase(ctx);
    }

    private async seedMenuItemSizeTestDb(ctx: DatabaseTestContext) {
        await this.menuItemTestUtil.initMenuItemSizeTestDatabase(ctx);
    }

    private async seedMenuItemTestDb(ctx: DatabaseTestContext) {
        await this.menuItemTestUtil.initMenuItemTestDatabase(ctx);
    }

    // Orders

    private async seedOrdersModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedOrderCategoryTestDb(ctx);
        await this.seedOrderTestDb(ctx);
        await this.seedOrderMenuItemTestDb(ctx);
    }

    private async seedOrderCategoryTestDb(ctx: DatabaseTestContext) {
        await this.orderTestUtil.initOrderCategoryTestDatabase(ctx);
    }

    /*private async seedOrderContainerItemTestDb(ctx: DatabaseTestContext) {
    
  }*/

    private async seedOrderMenuItemTestDb(ctx: DatabaseTestContext) {
        await this.orderTestUtil.initOrderMenuItemTestDatabase(ctx);
    }

    private async seedOrderTestDb(ctx: DatabaseTestContext) {
        await this.orderTestUtil.initOrderTestDatabase(ctx);
    }

    // Recipe
    private async seedRecipeModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedRecipeCategoryTestDb(ctx);
        await this.seedRecipeIngredientTestDb(ctx);
        await this.seedRecipeSubCategoryTestDb(ctx);
        await this.seedRecipeTestDb(ctx);
    }

    private async seedRecipeTestDb(ctx: DatabaseTestContext) {
        await this.recipeTestUtil.initRecipeTestingDatabase(ctx);
    }

    private async seedRecipeCategoryTestDb(ctx: DatabaseTestContext) {
        await this.recipeTestUtil.initRecipeCategoryTestingDatabase(ctx);
    }

    private async seedRecipeIngredientTestDb(ctx: DatabaseTestContext) {
        await this.recipeTestUtil.initRecipeIngredientTestingDatabase(ctx);
    }

    private async seedRecipeSubCategoryTestDb(ctx: DatabaseTestContext) {
        await this.recipeTestUtil.initRecipeSubCategoryTestingDatabase(ctx);
    }

    // Template

    private async seedTemplateModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedTemplateTestDb(ctx);
        await this.seedTemplateMenuItemTestDb(ctx);
    }

    private async seedTemplateTestDb(ctx: DatabaseTestContext) {
        await this.templateTestUtil.initTemplateTestDatabase(ctx);
    }

    private async seedTemplateMenuItemTestDb(ctx: DatabaseTestContext) {
        await this.templateTestUtil.initTemplateMenuItemTestDatabase(ctx);
    }

    // Role
    private async seedRoleModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedRoleTestDb(ctx);
    }

    private async seedRoleTestDb(_ctx: DatabaseTestContext) {
        const { tenant } = await this.getSeedFixtureLocation();
        const roles = ['admin', 'manager', 'staff'];
        for (const role of roles) {
            const roleExists = await this.roleRepo.findOne({
                where: { name: role, tenantId: tenant.id },
            });
            if (!roleExists) {
                await this.roleRepo.save({ name: role, tenantId: tenant.id });
            }
        }
    }

    // User
    /**
     * Calls seed Roles function before seeding users (is dependent on roles)
     */
    private async seedUserModuleTestDb(ctx: DatabaseTestContext) {
        await this.seedUserTestDb(ctx);
    }

    /**
     * Calls seed Roles function before seeding users (is dependent on roles)
     */
    private async seedUserTestDb(ctx: DatabaseTestContext) {
        await this.seedRoleTestDb(ctx);
        const { tenant, location } = await this.getSeedFixtureLocation();

        // Owner account: through the owner bootstrap (creates or promotes,
        // safe to re-run). The owner reaches every location of both
        // businesses without any UserLocation row.
        await bootstrapOwner(this.userService, this.requestContext, {
            username: 'admin',
            password:
                this.configService.get<string>('seed_admin_pwrd') || 'error',
            tenantId: tenant.id,
        });

        //Seed Manager account
        let managerUser = await this.userRepo.findOne({
            where: { name: 'manager', tenantId: tenant.id },
        });
        if (!managerUser) {
            managerUser = await this.userRepo.save({
                name: 'manager',
                password: 'manager',
                tenantId: tenant.id,
            });
        }
        await this.ensureUserLocation(tenant.id, location.id, managerUser, [
            'manager',
        ]);

        //Seed Staff account
        let staffUser = await this.userRepo.findOne({
            where: { name: 'staff', tenantId: tenant.id },
        });
        if (!staffUser) {
            staffUser = await this.userRepo.save({
                name: 'staff',
                password: 'staff',
                tenantId: tenant.id,
            });
        }
        await this.ensureUserLocation(tenant.id, location.id, staffUser, [
            'staff',
        ]);
    }
}
