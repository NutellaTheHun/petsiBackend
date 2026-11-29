import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemDto } from '../dto/menu-item/menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';
import { menuItemToDto } from '../utils/entity-transformers/menu-item.dto.transfomer';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';
import { MenuItemController } from './menu-item.controller';
import { RevisionHistoryService } from '../../revision-history/revision-history.service';

const P = `t${Date.now()}`;

describe('menu item revision history (controller)', () => {
    let testingUtil: MenuItemTestingUtil;
    let testCtx: DatabaseTestContext;
    let module: TestingModule;
    let controller: MenuItemController;
    let itemRepo: Repository<MenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];

    beforeAll(async () => {
        module = await getMenuItemTestingModule({ mockRevisionHistory: false });
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        controller = module.get<MenuItemController>(MenuItemController);
        itemRepo = module.get(getRepositoryToken(MenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);

        ({
            categories,
            sizes,
            singleItems,
            fixedContainerItems,
            varContainerItems,
        } = await testingUtil.seedItems(P, business.id));
    });

    afterAll(async () => {
        await itemRepo.delete([
            ...fixedContainerItems.map((i) => i.id),
            ...varContainerItems.map((i) => i.id),
            ...singleItems.map((i) => i.id),
        ]);
        await categoryRepo.delete(categories.map((c) => c.id));
        await sizeRepo.delete(sizes.map((s) => s.id));
        await businessRepo.delete(business.id);
        await module.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('creates revisions on create/update and records revert', async () => {
        const rhs = module.get(RevisionHistoryService);
        expect(
            typeof (rhs as unknown as Record<string, unknown>).listRevisions,
        ).toEqual('function');

        const dto = plainToInstance(MenuItemDto, {
            businessId: business.id,
            variableMaxAmount: null,
            containerMenuItems: [],
            dynamicProperties: [],
            name: `${P}-revision-item`,
            categoryId: categories[0].id,
            type: MENU_ITEM_TYPES.SINGLE,
            sizeIds: [sizes[0].id, sizes[1].id],
        });

        const created = await controller.create(dto);
        testCtx.addCleanupFunction(async () => {
            await itemRepo.delete(created.id);
        });

        const afterCreate = await rhs.listRevisions('menu_item', created.id);
        expect(afterCreate.length).toBeGreaterThanOrEqual(1);
        expect(afterCreate[0].revisionNumber).toEqual(1);
        expect(afterCreate[0].changeLog.kind).toEqual('created');

        const row = await itemRepo.findOneOrFail({
            where: { id: created.id },
            relations: [
                'category',
                'sizes',
                'containerMenuItems',
                'containerMenuItems.containedMenuItem',
                'containerMenuItems.containedItemSize',
            ],
        });
        const updateDto = menuItemToDto(row, {
            name: `${P}-revision-item-v2`,
        });
        await controller.update(created.id, updateDto);

        const afterUpdate = await rhs.listRevisions('menu_item', created.id);
        expect(afterUpdate.length).toBeGreaterThanOrEqual(2);
        expect(afterUpdate[0].revisionNumber).toEqual(2);
        expect(afterUpdate[0].changeLog.kind).toEqual('updated');

        // cache the current state, so the revert must invalidate it
        expect((await controller.findOne(created.id)).name).toEqual(
            `${P}-revision-item-v2`,
        );

        const reverted = await controller.revertMenuItem(created.id, 1);
        expect(reverted.name).toEqual(`${P}-revision-item`);
        expect(reverted.version).toEqual(3);
        // the revert's bump dropped the cached read
        const afterRevertRead = await controller.findOne(created.id);
        expect(afterRevertRead.name).toEqual(`${P}-revision-item`);
        expect(afterRevertRead.version).toEqual(3);

        const afterRevert = await rhs.listRevisions('menu_item', created.id);
        expect(afterRevert[0].revisionNumber).toEqual(3);
        expect(afterRevert[0].changeLog.kind).toEqual('reverted');
    });

    it('serves changeLog and payload in detail endpoint', async () => {
        const rhs = module.get(RevisionHistoryService);

        const created = await controller.create(
            plainToInstance(MenuItemDto, {
                businessId: business.id,
                variableMaxAmount: null,
                containerMenuItems: [],
                dynamicProperties: [],
                name: `${P}-revision-detail-item`,
                categoryId: categories[0].id,
                type: MENU_ITEM_TYPES.SINGLE,
                sizeIds: [sizes[0].id],
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await itemRepo.delete(created.id);
        });

        const revisions = await rhs.listRevisions('menu_item', created.id);
        if (!revisions.length)
            throw new Error('expected menu item to have revisions');

        const rev = await rhs.getRevisionOrThrow(
            'menu_item',
            created.id,
            revisions[0].revisionNumber,
        );
        expect(rev.revisionNumber).toEqual(revisions[0].revisionNumber);
        expect(rev.changeLog).toBeDefined();
        expect(rev.payload).toBeDefined();
    });

    it('404s revision reads/revert for a menu item that does not exist', async () => {
        await expect(
            controller.listMenuItemRevisions(9_999_999),
        ).rejects.toThrow(NotFoundException);
        await expect(
            controller.getMenuItemRevision(9_999_999, 1),
        ).rejects.toThrow(NotFoundException);
        await expect(controller.revertMenuItem(9_999_999, 1)).rejects.toThrow(
            NotFoundException,
        );
    });
});
