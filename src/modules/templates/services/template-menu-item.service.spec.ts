import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';
import { getTemplateTestingModule } from '../utils/template-testing.module';
import { TemplateTestingUtil } from '../utils/template-testing.util';
import { TemplateMenuItemService } from './template-menu-item.service';

const P = `t${Date.now()}`;

/** Read-only: template items are written through the template (see template.service.spec). */
describe('Template menu item service', () => {
    let testingUtil: TemplateTestingUtil;
    let templateItemService: TemplateMenuItemService;
    let testCtx: DatabaseTestContext;

    let templateRepo: Repository<Template>;
    let templateItemRepo: Repository<TemplateMenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let itemRepo: Repository<MenuItem>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let templates: Template[];
    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let templateMenuItems: TemplateMenuItem[];

    beforeAll(async () => {
        const module: TestingModule = await getTemplateTestingModule();
        testingUtil = module.get<TemplateTestingUtil>(TemplateTestingUtil);
        templateItemService = module.get(TemplateMenuItemService);

        templateRepo = module.get(getRepositoryToken(Template));
        templateItemRepo = module.get(getRepositoryToken(TemplateMenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        itemRepo = module.get(getRepositoryToken(MenuItem));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);

        ({
            templates,
            categories,
            sizes,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            templateMenuItems,
        } = await testingUtil.seedTemplateMenuItems(P, business.id));
    });

    afterAll(async () => {
        await templateItemRepo.delete(templateMenuItems.map((t) => t.id));
        await templateRepo.delete(templates.map((t) => t.id));
        const allItems = [
            ...singleItems,
            ...fixedContainerItems,
            ...varContainerItems,
        ];
        await itemRepo.delete(allItems.map((i) => i.id));
        await sizeRepo.delete(sizes.map((s) => s.id));
        await categoryRepo.delete(categories.map((c) => c.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('should find seeded template menu item in findAll results', async () => {
        const result = await templateItemService.findAll({ limit: 100 });
        const found = result.items.find(
            (i) => i.id === templateMenuItems[0].id,
        );
        expect(found).toBeDefined();
    });

    it('should find seeded template menu items filtered by parentTemplate', async () => {
        const expectedIds = templateMenuItems
            .filter((i) => i.parentTemplate.id === templates[0].id)
            .map((i) => i.id)
            .sort();
        expect(expectedIds.length).toBeGreaterThan(0);

        const result = await templateItemService.findAll({
            filters: [`parentTemplate=${templates[0].id}`],
            limit: 100,
        });
        expect(result.items.map((i) => i.id).sort()).toEqual(
            expect.arrayContaining(expectedIds),
        );
        expect(
            result.items.every(
                (i) =>
                    i.parentTemplate?.id === templates[0].id ||
                    !i.parentTemplate,
            ),
        ).toBe(true);
    });

    it('should find one template menu item with relations', async () => {
        const result = await templateItemService.findOne(
            templateMenuItems[1].id,
            ['parentTemplate', 'menuItem'],
        );
        expect(result.id).toBe(templateMenuItems[1].id);
        expect(result.parentTemplate).toBeDefined();
        expect(result.menuItem).toBeDefined();
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(templateItemService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
