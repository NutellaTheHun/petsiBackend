import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import {
    DynamicPropertyConfig,
    HolderEntityType,
    ValueType,
} from '../../dynamic-properties/entities/dynamic-property-config.entity';
import { RevisionHistory } from '../../revision-history/entities/revision-history.entity';
import { REVISION_ENTITY_TYPES } from '../../revision-history/constants/revision-entity-type';
import { persistedChangeLogToDto } from '../../revision-history/utils/change-log-builder';
import { menuItemToDto } from '../utils/entity-transformers/menu-item.dto.transfomer';
import {
    MenuItemSnapshotV3,
    MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION,
} from '../utils/snapshots/menu-item-snapshot.v3';
import { MenuItemContainerItemRowDto } from '../dto/menu-item-container-item/menu-item-container-item-row.dto';
import { MenuItemDto } from '../dto/menu-item/menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemDynamicPropertyValue } from '../entities/menu-item-dynamic-property-value.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';
import { MenuItemService } from './menu-item.service';

class TestableMenuItemService extends MenuItemService {
    async createEntityForTest(
        dto: MenuItemDto,
        manager: EntityManager,
    ): Promise<MenuItem> {
        return this.createEntity(dto, manager);
    }
}

const P = `t${Date.now()}`;

/** A full create DTO: `fields` over empty arrays and `null` nullables. */
const full = (fields: Record<string, unknown>) =>
    plainToInstance(MenuItemDto, {
        categoryId: null,
        variableMaxAmount: null,
        containerMenuItems: [],
        dynamicProperties: [],
        ...fields,
    });

/** Every relation `menuItemToDto` needs (what `update` loads). */
const DTO_RELATIONS = [
    'category',
    'sizes',
    'containerMenuItems',
    'containerMenuItems.parentItemSize',
    'containerMenuItems.containedMenuItem',
    'containerMenuItems.containedItemSize',
    'dynamicPropertyValues',
    'dynamicPropertyValues.config',
];

describe('menu item service', () => {
    let testingUtil: MenuItemTestingUtil;
    let service: TestableMenuItemService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let itemRepo: Repository<MenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let containerItemRepo: Repository<MenuItemContainerItem>;
    let valueRepo: Repository<MenuItemDynamicPropertyValue>;
    let configRepo: Repository<DynamicPropertyConfig>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let containerLines: MenuItemContainerItem[];

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule({
            menuItemServiceClass: TestableMenuItemService,
        });
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        service = module.get<MenuItemService>(
            MenuItemService,
        ) as TestableMenuItemService;
        dataSource = module.get(DataSource);
        itemRepo = module.get(getRepositoryToken(MenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        containerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        valueRepo = module.get(
            getRepositoryToken(MenuItemDynamicPropertyValue),
        );
        configRepo = module.get(getRepositoryToken(DynamicPropertyConfig));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);

        ({
            categories,
            sizes,
            singleItems,
            fixedContainerItems,
            varContainerItems,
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

    const loadItem = (id: number) =>
        itemRepo.findOneOrFail({ where: { id }, relations: DTO_RELATIONS });

    /** The stored item as its full DTO (current version), with `merge` applied. */
    const fullDto = async (id: number, merge: Partial<MenuItemDto> = {}) =>
        menuItemToDto(await loadItem(id), merge);

    describe('single item lifecycle', () => {
        let created: MenuItem;

        it('should create item of type single', async () => {
            const dto = full({
                businessId: business.id,
                name: `${P}-single-item`,
                type: MENU_ITEM_TYPES.SINGLE,
                categoryId: categories[0].id,
                sizeIds: [sizes[0].id, sizes[1].id],
            });
            await dataSource.transaction(async (manager) => {
                created = await service.createEntityForTest(dto, manager);
            });
            expect(created.id).toBeDefined();
            expect(created.name).toBe(dto.name);
            expect(created.type).toBe(MENU_ITEM_TYPES.SINGLE);
        });

        it('should remove single item', async () => {
            await service.remove(created.id);
            await expect(service.findOne(created.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    /** A menu item's container lines, by id, with their references. */
    const linesOf = (menuItemId: number) =>
        containerItemRepo.find({
            where: { parentMenuItem: { id: menuItemId } },
            relations: [
                'parentItemSize',
                'containedMenuItem',
                'containedItemSize',
            ],
            order: { id: 'ASC' },
        });

    const line = (fields: {
        id?: number;
        parentItemSizeId: number;
        containedMenuItemId: number;
        containedItemSizeId: number;
        quantity: number;
    }) => plainToInstance(MenuItemContainerItemRowDto, fields);

    describe('container lifecycle (container lines are a full set)', () => {
        let container: MenuItem;
        /** Line ids as created, in the create request's order. */
        let createdIds: number[];

        it('creates the container with its lines, returned in incoming order', async () => {
            container = await service.create(
                full({
                    businessId: business.id,
                    name: `${P}-lifecycle-container`,
                    type: MENU_ITEM_TYPES.CONTAINER,
                    categoryId: categories[0].id,
                    sizeIds: [sizes[2].id, sizes[3].id],
                    containerMenuItems: [
                        line({
                            parentItemSizeId: sizes[3].id,
                            containedMenuItemId: singleItems[1].id,
                            containedItemSizeId: sizes[1].id,
                            quantity: 3,
                        }),
                        line({
                            parentItemSizeId: sizes[2].id,
                            containedMenuItemId: singleItems[0].id,
                            containedItemSizeId: sizes[0].id,
                            quantity: 1,
                        }),
                        line({
                            parentItemSizeId: sizes[2].id,
                            containedMenuItemId: singleItems[1].id,
                            containedItemSizeId: sizes[0].id,
                            quantity: 2,
                        }),
                    ],
                }),
            );
            expect(container.id).toBeDefined();
            expect(container.version).toBe(1);
            expect(
                container.containerMenuItems?.map((l) => l.quantity),
            ).toEqual([3, 1, 2]);
            createdIds = (container.containerMenuItems ?? []).map((l) => l.id);

            const stored = await linesOf(container.id);
            expect(stored.map((l) => l.id).sort()).toEqual(
                [...createdIds].sort(),
            );
        });

        it('updates kept lines by id, creates new rows and deletes the ones left out (a lines-only change bumps the version)', async () => {
            const [first, second, third] = createdIds;
            const updatedItem = await service.update(
                container.id,
                await fullDto(container.id, {
                    containerMenuItems: [
                        line({
                            id: second,
                            parentItemSizeId: sizes[3].id,
                            containedMenuItemId: singleItems[2].id,
                            containedItemSizeId: sizes[1].id,
                            quantity: 5,
                        }),
                        line({
                            parentItemSizeId: sizes[2].id,
                            containedMenuItemId: singleItems[3].id,
                            containedItemSizeId: sizes[0].id,
                            quantity: 4,
                        }),
                        line({
                            id: first,
                            parentItemSizeId: sizes[3].id,
                            containedMenuItemId: singleItems[1].id,
                            containedItemSizeId: sizes[1].id,
                            quantity: 3,
                        }),
                    ],
                }),
            );
            expect(updatedItem.version).toBe(2);

            const stored = await linesOf(container.id);
            expect(stored).toHaveLength(3);
            const byId = new Map(stored.map((l) => [l.id, l]));
            const updated = byId.get(second);
            expect(updated?.quantity).toBe(5);
            expect(updated?.parentItemSize.id).toBe(sizes[3].id);
            expect(updated?.containedMenuItem.id).toBe(singleItems[2].id);
            expect(updated?.containedItemSize.id).toBe(sizes[1].id);
            expect(byId.get(first)?.quantity).toBe(3);
            expect(byId.has(third)).toBe(false);
            expect(
                await containerItemRepo.findOne({ where: { id: third } }),
            ).toBeNull();
            const added = stored.find((l) => !createdIds.includes(l.id));
            expect(added?.containedMenuItem.id).toBe(singleItems[3].id);
        });

        it('applies every top-level field, keeps echoed lines, and returns the next version', async () => {
            const before = await linesOf(container.id);
            const updated = await service.update(
                container.id,
                await fullDto(container.id, {
                    name: `${P}-lifecycle-container-renamed`,
                    categoryId: null,
                }),
            );
            expect(updated.version).toBe(3);
            const reloaded = await loadItem(container.id);
            expect(reloaded.name).toBe(`${P}-lifecycle-container-renamed`);
            expect(reloaded.category).toBeNull();
            expect(reloaded.version).toBe(3);
            expect(await linesOf(container.id)).toEqual(before);
        });

        it('a stale version is VERSION_CONFLICT and leaves the item and its lines untouched', async () => {
            const stale = await fullDto(container.id, {
                name: `${P}-lifecycle-container-stale`,
                containerMenuItems: [],
                version: 2,
            });
            const beforeItem = await loadItem(container.id);
            const beforeLines = await linesOf(container.id);

            await expect(service.update(container.id, stale)).rejects.toThrow(
                VersionConflictException,
            );

            const after = await loadItem(container.id);
            expect(after.version).toBe(beforeItem.version);
            expect(after.name).toBe(beforeItem.name);
            expect(await linesOf(container.id)).toEqual(beforeLines);
        });

        it('deletes every line for []', async () => {
            const updated = await service.update(
                container.id,
                await fullDto(container.id, { containerMenuItems: [] }),
            );
            expect(updated.version).toBe(4);
            expect(await linesOf(container.id)).toHaveLength(0);
        });

        it('should remove the container', async () => {
            await service.remove(container.id);
            await expect(service.findOne(container.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('turning a container single deletes its lines', async () => {
        const created = await service.create(
            full({
                businessId: business.id,
                name: `${P}-becomes-single`,
                type: MENU_ITEM_TYPES.CONTAINER,
                categoryId: categories[0].id,
                sizeIds: [sizes[2].id],
                containerMenuItems: [
                    line({
                        parentItemSizeId: sizes[2].id,
                        containedMenuItemId: singleItems[0].id,
                        containedItemSizeId: sizes[0].id,
                        quantity: 1,
                    }),
                ],
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await itemRepo.delete(created.id);
        });

        await service.update(
            created.id,
            await fullDto(created.id, {
                type: MENU_ITEM_TYPES.SINGLE,
                containerMenuItems: [],
            }),
        );
        const reloaded = await loadItem(created.id);
        expect(reloaded.type).toBe(MENU_ITEM_TYPES.SINGLE);
        expect(reloaded.variableMaxAmount).toBeNull();
        expect(await linesOf(created.id)).toHaveLength(0);
    });

    it('should find seeded item in findAll results', async () => {
        const result = await service.findAll({ limit: 100 });
        const found = result.items.find((i) => i.id === singleItems[0].id);
        expect(found).toBeDefined();
    });

    it('should find all items with search by name', async () => {
        const result = await service.findAll({ search: P, limit: 100 });
        expect(result.items.length).toBeGreaterThan(0);
        expect(result.items.every((i) => i.name.includes(P))).toBe(true);
    });

    it('should find all items with filter by category', async () => {
        const cat = categories[0];
        const result = await service.findAll({
            filters: [`category=${cat.id}`],
            limit: 100,
        });
        expect(result.items.length).toBeGreaterThan(0);
        // singleItems[0] is seeded with categories[0]
        const resultIds = result.items.map((i) => i.id);
        expect(resultIds).toContain(singleItems[0].id);
    });

    it('should find all items with filter by type', async () => {
        const result = await service.findAll({
            filters: [`type=${MENU_ITEM_TYPES.SINGLE}`],
            limit: 100,
        });
        const seededSingle = result.items.find(
            (i) => i.id === singleItems[0].id,
        );
        expect(seededSingle).toBeDefined();
        expect(
            result.items.every((i) => i.type === MENU_ITEM_TYPES.SINGLE),
        ).toBe(true);
    });

    it('should find one item with relations', async () => {
        const container = fixedContainerItems[0];
        const result = await service.findOne(container.id, [
            'category',
            'sizes',
            'containerMenuItems',
            'containerMenuItems.containedMenuItem',
            'containerMenuItems.containedItemSize',
        ]);
        expect(result.id).toBe(container.id);
        expect(result.category).toBeDefined();
        expect(result.sizes).toBeDefined();
        expect(Array.isArray(result.containerMenuItems)).toBe(true);
        expect(result.containerMenuItems?.[0].containedMenuItem).toBeDefined();
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('dynamic property value write path', () => {
        let testFilepathConfig: DynamicPropertyConfig;
        let testEntityRefConfig: DynamicPropertyConfig;
        let dpTestItemId: number;
        let dpOmitTestItemId: number;

        beforeAll(async () => {
            testFilepathConfig = await configRepo.save(
                configRepo.create({
                    holderEntityType: HolderEntityType.MenuItem,
                    propertyName: `${P}-service-spec-filepath`,
                    valueType: ValueType.Filepath,
                }),
            );
            testEntityRefConfig = await configRepo.save(
                configRepo.create({
                    holderEntityType: HolderEntityType.MenuItem,
                    propertyName: `${P}-service-spec-entity-ref`,
                    valueType: ValueType.EntityReference,
                    valueEntityType: 'menuItem',
                }),
            );
        });

        afterAll(async () => {
            if (dpTestItemId) await itemRepo.delete(dpTestItemId);
            if (dpOmitTestItemId) await itemRepo.delete(dpOmitTestItemId);
            await configRepo.delete([
                testFilepathConfig.id,
                testEntityRefConfig.id,
            ]);
        });

        it('should persist value rows when creating MenuItem with dynamicProperties', async () => {
            const dto = full({
                businessId: business.id,
                name: `${P}-dp-create-test`,
                type: MENU_ITEM_TYPES.SINGLE,
                categoryId: categories[0].id,
                sizeIds: [sizes[0].id],
                dynamicProperties: [
                    {
                        configId: testFilepathConfig.id,
                        value: '/images/test.jpg',
                    },
                ],
            });

            await dataSource.transaction(async (manager) => {
                const result = await service.createEntityForTest(dto, manager);
                dpTestItemId = result.id;
            });

            const row = await valueRepo.findOne({
                where: {
                    menuItem: { id: dpTestItemId },
                    config: { id: testFilepathConfig.id },
                },
            });
            expect(row).not.toBeNull();
            expect(row!.valueText).toBe('/images/test.jpg');
        });

        it('should upsert value row (keeping its id) when updating with a new value', async () => {
            const valueRow = () =>
                valueRepo.findOne({
                    where: {
                        menuItem: { id: dpTestItemId },
                        config: { id: testFilepathConfig.id },
                    },
                });
            const before = await valueRow();

            await service.update(
                dpTestItemId,
                await fullDto(dpTestItemId, {
                    dynamicProperties: [
                        {
                            configId: testFilepathConfig.id,
                            value: '/images/updated.jpg',
                        },
                    ],
                }),
            );

            const row = await valueRow();
            expect(row).not.toBeNull();
            expect(row!.id).toBe(before!.id);
            expect(row!.valueText).toBe('/images/updated.jpg');
        });

        it('should delete value row when updating with value: null', async () => {
            await service.update(
                dpTestItemId,
                await fullDto(dpTestItemId, {
                    dynamicProperties: [
                        { configId: testFilepathConfig.id, value: null },
                    ],
                }),
            );

            const row = await valueRepo.findOne({
                where: {
                    menuItem: { id: dpTestItemId },
                    config: { id: testFilepathConfig.id },
                },
            });
            expect(row).toBeNull();
        });

        it('deletes a value row whose config is left out (the array is the full set)', async () => {
            const dto = full({
                businessId: business.id,
                name: `${P}-dp-omit-test`,
                type: MENU_ITEM_TYPES.SINGLE,
                categoryId: categories[0].id,
                sizeIds: [sizes[0].id],
                dynamicProperties: [
                    {
                        configId: testFilepathConfig.id,
                        value: '/drop/this.jpg',
                    },
                ],
            });

            await dataSource.transaction(async (manager) => {
                const result = await service.createEntityForTest(dto, manager);
                dpOmitTestItemId = result.id;
            });

            await service.update(
                dpOmitTestItemId,
                await fullDto(dpOmitTestItemId, { dynamicProperties: [] }),
            );

            const row = await valueRepo.findOne({
                where: {
                    menuItem: { id: dpOmitTestItemId },
                    config: { id: testFilepathConfig.id },
                },
            });
            expect(row).toBeNull();
        });

        it('should SET NULL on valueEntity when the referenced MenuItem is deleted', async () => {
            let refItemId!: number;
            await dataSource.transaction(async (manager) => {
                const ref = await service.createEntityForTest(
                    full({
                        businessId: business.id,
                        name: `${P}-ref-item-set-null`,
                        type: MENU_ITEM_TYPES.SINGLE,
                        categoryId: categories[0].id,
                        sizeIds: [sizes[0].id],
                    }),
                    manager,
                );
                refItemId = ref.id;
            });

            let holderItemId!: number;
            await dataSource.transaction(async (manager) => {
                const holder = await service.createEntityForTest(
                    full({
                        businessId: business.id,
                        name: `${P}-holder-item-set-null`,
                        type: MENU_ITEM_TYPES.SINGLE,
                        categoryId: categories[0].id,
                        sizeIds: [sizes[0].id],
                        dynamicProperties: [
                            {
                                configId: testEntityRefConfig.id,
                                value: String(refItemId),
                            },
                        ],
                    }),
                    manager,
                );
                holderItemId = holder.id;
            });
            testCtx.addCleanupFunction(async () => {
                await itemRepo.delete(holderItemId);
            });

            let row = await valueRepo.findOne({
                where: {
                    menuItem: { id: holderItemId },
                    config: { id: testEntityRefConfig.id },
                },
                relations: ['valueEntity'],
            });
            expect(row).not.toBeNull();
            expect(row!.valueEntity?.id).toBe(refItemId);

            await service.remove(refItemId);

            row = await valueRepo.findOne({
                where: {
                    menuItem: { id: holderItemId },
                    config: { id: testEntityRefConfig.id },
                },
                relations: ['valueEntity'],
            });
            expect(row).not.toBeNull();
            expect(row!.valueEntity).toBeNull();
        });
    });

    describe('business', () => {
        it('create stores the business from the dto', async () => {
            const dto = full({
                businessId: business.id,
                name: `${P}-business-stamped`,
                type: MENU_ITEM_TYPES.SINGLE,
                categoryId: categories[0].id,
                sizeIds: [sizes[0].id],
            });
            const created = await service.create(dto);
            testCtx.addCleanupFunction(async () => {
                await itemRepo.delete(created.id);
            });
            expect(created.businessId).toBe(business.id);
        });
    });
});

describe('menu item service – revision history snapshots', () => {
    let itemService: MenuItemService;
    let testCtx: DatabaseTestContext;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let configRepo: Repository<DynamicPropertyConfig>;
    let revisionRepo: Repository<RevisionHistory>;
    let itemRepo: Repository<MenuItem>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let seedItemIds: number[];
    let singleItems: MenuItem[];
    let containerItemRepo: Repository<MenuItemContainerItem>;

    const PR = `${P}r`;

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule({
            mockRevisionHistory: false,
        });
        const testingUtil =
            module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        itemService = module.get(MenuItemService);
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        configRepo = module.get(getRepositoryToken(DynamicPropertyConfig));
        revisionRepo = module.get(getRepositoryToken(RevisionHistory));
        containerItemRepo = module.get(
            getRepositoryToken(MenuItemContainerItem),
        );
        itemRepo = module.get(getRepositoryToken(MenuItem));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, PR);

        const seedResult = await testingUtil.seedItems(PR, business.id);
        ({ categories, sizes, singleItems } = seedResult);
        // seedItems also creates single/container MenuItem rows as a side
        // effect (needed as category/size dependents); this describe block
        // only reads categories/sizes but still owns cleaning those up so
        // they don't leak into other code paths that query MenuItem globally
        // by type (e.g. SeedService's container-item fixture builder).
        seedItemIds = [
            ...seedResult.singleItems,
            ...seedResult.fixedContainerItems,
            ...seedResult.varContainerItems,
        ].map((i) => i.id);
    });

    afterAll(async () => {
        await itemRepo.delete(seedItemIds);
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

    describe('v3 snapshot with dynamicProperties', () => {
        let testConfig: DynamicPropertyConfig;
        let createdItem: MenuItem;

        beforeAll(async () => {
            testConfig = await configRepo.save(
                configRepo.create({
                    holderEntityType: HolderEntityType.MenuItem,
                    propertyName: `${PR}-rev-spec-filepath`,
                    valueType: ValueType.Filepath,
                }),
            );
        });

        afterAll(async () => {
            if (createdItem) await itemRepo.delete(createdItem.id);
            await configRepo.delete(testConfig.id);
        });

        it('should store a v3 snapshot with dynamicProperties on create', async () => {
            const dto = full({
                businessId: business.id,
                name: `${PR}-rev-create-test`,
                type: MENU_ITEM_TYPES.SINGLE,
                categoryId: categories[0].id,
                sizeIds: [sizes[0].id],
                dynamicProperties: [
                    { configId: testConfig.id, value: '/images/snap.jpg' },
                ],
            });

            createdItem = await itemService.create(dto);

            const revision = await revisionRepo.findOne({
                where: {
                    entityType: REVISION_ENTITY_TYPES.MENU_ITEM,
                    entityId: createdItem.id,
                    revisionNumber: 1,
                },
            });

            expect(revision).not.toBeNull();
            const snap = revision!.payload as unknown as MenuItemSnapshotV3;
            expect(snap.payloadVersion).toBe(
                MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION,
            );
            expect(Array.isArray(snap.dynamicProperties)).toBe(true);
            expect(snap.dynamicProperties).toHaveLength(1);
            expect(snap.dynamicProperties[0].configId).toBe(testConfig.id);
            expect(snap.dynamicProperties[0].valueText).toBe(
                '/images/snap.jpg',
            );
            expect(snap.dynamicProperties[0].valueEntityId).toBeNull();
        });

        it('should store a v3 snapshot with updated dynamicProperties on update', async () => {
            const item = await itemRepo.findOneOrFail({
                where: { id: createdItem.id },
                relations: DTO_RELATIONS,
            });

            const dto = menuItemToDto(item, {
                dynamicProperties: [
                    {
                        configId: testConfig.id,
                        value: '/images/updated-snap.jpg',
                    },
                ],
            });

            await itemService.update(item.id, dto);

            const revision = await revisionRepo.findOne({
                where: {
                    entityType: REVISION_ENTITY_TYPES.MENU_ITEM,
                    entityId: item.id,
                    revisionNumber: 2,
                },
            });

            expect(revision).not.toBeNull();
            const snap = revision!.payload as unknown as MenuItemSnapshotV3;
            expect(snap.payloadVersion).toBe(
                MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION,
            );
            expect(snap.dynamicProperties[0].valueText).toBe(
                '/images/updated-snap.jpg',
            );
        });
    });

    it('should store dynamicProperties: [] for an item with no dynamic property values', async () => {
        const dto = full({
            businessId: business.id,
            name: `${PR}-rev-no-props-test`,
            type: MENU_ITEM_TYPES.SINGLE,
            categoryId: categories[0].id,
            sizeIds: [sizes[0].id],
        });

        const created = await itemService.create(dto);
        testCtx.addCleanupFunction(async () => {
            await itemRepo.delete(created.id);
        });

        const revision = await revisionRepo.findOne({
            where: {
                entityType: REVISION_ENTITY_TYPES.MENU_ITEM,
                entityId: created.id,
                revisionNumber: 1,
            },
        });

        expect(revision).not.toBeNull();
        const snap = revision!.payload as unknown as MenuItemSnapshotV3;
        expect(snap.payloadVersion).toBe(MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION);
        expect(snap.dynamicProperties).toEqual([]);
    });

    describe('revisions from snapshot diffs', () => {
        let container: MenuItem;

        const revisionsOf = (id: number) =>
            revisionRepo.find({
                where: {
                    entityType: REVISION_ENTITY_TYPES.MENU_ITEM,
                    entityId: id,
                },
                order: { revisionNumber: 'ASC' },
            });

        const linesOf = (id: number) =>
            containerItemRepo.find({
                where: { parentMenuItem: { id } },
                relations: [
                    'parentItemSize',
                    'containedMenuItem',
                    'containedItemSize',
                ],
                order: { id: 'ASC' },
            });

        const row = (fields: Partial<MenuItemContainerItemRowDto>) =>
            plainToInstance(MenuItemContainerItemRowDto, fields);

        /** An update echoing the stored container, lines included. */
        async function echo(): Promise<MenuItemDto> {
            const stored = await itemRepo.findOneOrFail({
                where: { id: container.id },
                relations: DTO_RELATIONS,
            });
            return menuItemToDto(stored);
        }

        beforeAll(async () => {
            container = await itemService.create(
                full({
                    businessId: business.id,
                    name: `${PR}-rev-container`,
                    type: MENU_ITEM_TYPES.CONTAINER,
                    categoryId: categories[0].id,
                    sizeIds: [sizes[2].id, sizes[3].id],
                    containerMenuItems: [
                        row({
                            parentItemSizeId: sizes[2].id,
                            containedMenuItemId: singleItems[0].id,
                            containedItemSizeId: sizes[0].id,
                            quantity: 1,
                        }),
                        row({
                            parentItemSizeId: sizes[2].id,
                            containedMenuItemId: singleItems[1].id,
                            containedItemSizeId: sizes[0].id,
                            quantity: 2,
                        }),
                        row({
                            parentItemSizeId: sizes[3].id,
                            containedMenuItemId: singleItems[2].id,
                            containedItemSizeId: sizes[1].id,
                            quantity: 3,
                        }),
                    ],
                }),
            );
        });

        afterAll(async () => {
            await revisionRepo.delete({
                entityType: REVISION_ENTITY_TYPES.MENU_ITEM,
                entityId: container.id,
            });
            await itemRepo.delete(container.id);
        });

        it('an echoed update bumps the version and writes no revision', async () => {
            expect(await revisionsOf(container.id)).toHaveLength(1);
            const updated = await itemService.update(
                container.id,
                await echo(),
            );
            expect(updated.version).toBe(2);
            expect(await revisionsOf(container.id)).toHaveLength(1);
        });

        it('a real change writes one revision whose change log counts the changed lines', async () => {
            const dto = await echo();
            const [kept, changed] = dto.containerMenuItems;
            await itemService.update(
                container.id,
                plainToInstance(MenuItemDto, {
                    ...dto,
                    name: `${PR}-rev-container-v2`,
                    // first kept as is, second's quantity changed, third
                    // removed, one new line
                    containerMenuItems: [
                        kept,
                        { ...changed, quantity: 7 },
                        row({
                            parentItemSizeId: sizes[3].id,
                            containedMenuItemId: singleItems[3].id,
                            containedItemSizeId: sizes[1].id,
                            quantity: 4,
                        }),
                    ],
                }),
            );

            const revisions = await revisionsOf(container.id);
            expect(revisions).toHaveLength(2);
            const changeLog = persistedChangeLogToDto(revisions[1].changeLog);
            expect(changeLog.kind).toBe('updated');
            expect(changeLog.snapshotVersion).toBe(
                MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION,
            );
            expect(changeLog.changes).toEqual(
                expect.arrayContaining([
                    {
                        op: 'scalar',
                        path: 'name',
                        from: `${PR}-rev-container`,
                        to: `${PR}-rev-container-v2`,
                    },
                    {
                        op: 'aggregate',
                        path: 'containerItems',
                        added: 1,
                        removed: 1,
                        updated: 1,
                        modified: true,
                    },
                ]),
            );
            expect(changeLog.changes).toHaveLength(2);
            const snap = revisions[1].payload as unknown as MenuItemSnapshotV3;
            expect(snap.containerItems.map((l) => l.quantity).sort()).toEqual([
                1, 4, 7,
            ]);
        });

        it('reverting to the create snapshot restores the original lines and bumps the version', async () => {
            const preRevert = await echo();
            expect(preRevert.version).toBe(3);

            const reverted = await itemService.revertToRevision(
                container.id,
                1,
            );
            expect(reverted.version).toBe(4);

            const reloaded = await itemRepo.findOneOrFail({
                where: { id: container.id },
            });
            expect(reloaded.name).toBe(`${PR}-rev-container`);
            expect(reloaded.version).toBe(4);
            const lines = await linesOf(container.id);
            expect(
                lines
                    .map((l) => [
                        l.parentItemSize.id,
                        l.containedMenuItem.id,
                        l.containedItemSize.id,
                        l.quantity,
                    ])
                    .sort(),
            ).toEqual(
                [
                    [sizes[2].id, singleItems[0].id, sizes[0].id, 1],
                    [sizes[2].id, singleItems[1].id, sizes[0].id, 2],
                    [sizes[3].id, singleItems[2].id, sizes[1].id, 3],
                ].sort(),
            );

            const revisions = await revisionsOf(container.id);
            expect(revisions).toHaveLength(3);
            expect(persistedChangeLogToDto(revisions[2].changeLog).kind).toBe(
                'reverted',
            );

            // a PUT carrying the pre-revert version is stale. (The body is
            // the current echo: revert rebuilt the lines with new ids, so the
            // pre-revert body's line ids would fail validation first.)
            const stale = plainToInstance(MenuItemDto, {
                ...(await echo()),
                version: preRevert.version,
            });
            await expect(
                itemService.update(container.id, stale),
            ).rejects.toThrow(VersionConflictException);
            expect(
                (await itemRepo.findOneOrFail({ where: { id: container.id } }))
                    .version,
            ).toBe(4);
        });
    });
});
