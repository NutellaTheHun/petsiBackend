import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MenuItemContainerItemService } from './menu-item-container-item.service';

const P = `t${Date.now()}`;

/** Read-only: container lines are written through the menu item (see menu-item.service.spec). */
describe('menu item container item service', () => {
    let testingUtil: MenuItemTestingUtil;
    let service: MenuItemContainerItemService;
    let testCtx: DatabaseTestContext;
    let containerItemRepo: Repository<MenuItemContainerItem>;
    let itemRepo: Repository<MenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: MenuItemCategory[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let sizes: MenuItemSize[];
    let containerLines: MenuItemContainerItem[];

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        service = module.get(MenuItemContainerItemService);
        containerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        itemRepo = module.get(getRepositoryToken(MenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);

        ({
            categories,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            sizes,
            containerLines,
        } = await testingUtil.seedContainerLines(P, business.id));
    });

    afterAll(async () => {
        await containerItemRepo.delete(containerLines.map((l) => l.id));
        await itemRepo.delete([
            ...fixedContainerItems.map((i) => i.id),
            ...varContainerItems.map((i) => i.id),
            ...singleItems.map((i) => i.id),
        ]);
        await categoryRepo.delete(categories.map((c) => c.id));
        await sizeRepo.delete(sizes.map((s) => s.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('should find seeded container line in findAll results', async () => {
        const result = await service.findAll({ limit: 100 });
        const found = result.items.find((ci) => ci.id === containerLines[0].id);
        expect(found).toBeDefined();
    });

    it('should find all container items with filter by parentMenuItem', async () => {
        const parent = fixedContainerItems[0];
        const linesForParent = containerLines.filter(
            (l) => l.parentMenuItem.id === parent.id,
        );
        const result = await service.findAll({
            filters: [`parentMenuItem=${parent.id}`],
            limit: 100,
        });
        expect(result.items.length).toBe(linesForParent.length);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
