import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { TemplateMenuItemRowDto } from '../dto/template-menu-item/template-menu-item-row.dto';
import { TemplateDto } from '../dto/template/template.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { templateToDto } from '../utils/entity-transformers/template.dto.transformer';
import { getTemplateTestingModule } from '../utils/template-testing.module';
import { TemplateTestingUtil } from '../utils/template-testing.util';
import { TemplateService } from './template.service';

const P = `t${Date.now()}`;

describe('Template Service', () => {
    let testingUtil: TemplateTestingUtil;
    let templateService: TemplateService;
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
        templateService = module.get(TemplateService);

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

    /** A template's items, by id, with their menu items. */
    const itemsOf = (templateId: number) =>
        templateItemRepo.find({
            where: { parentTemplate: { id: templateId } },
            relations: ['menuItem'],
            order: { id: 'ASC' },
        });

    /** The stored template as its full DTO (current version), with `merge` applied. */
    const dtoOf = async (
        templateId: number,
        merge: Partial<TemplateDto> = {},
    ) =>
        templateToDto(
            await templateRepo.findOneOrFail({
                where: { id: templateId },
                relations: ['templateMenuItems', 'templateMenuItems.menuItem'],
            }),
            merge,
        );

    const row = (fields: {
        id?: number;
        displayName: string;
        menuItemId: number;
        tablePosIndex: number;
    }) => plainToInstance(TemplateMenuItemRowDto, fields);

    describe('template lifecycle (template items are a full set)', () => {
        let template: Template;
        /** Template item ids as created, in the create request's order. */
        let createdIds: number[];

        it('creates the template with its items, returned in incoming order', async () => {
            template = await templateService.create(
                plainToInstance(TemplateDto, {
                    businessId: business.id,
                    name: `${P}-lifecycle-template`,
                    templateMenuItems: [
                        row({
                            displayName: `${P}-row-c`,
                            menuItemId: singleItems[2].id,
                            tablePosIndex: 3,
                        }),
                        row({
                            displayName: `${P}-row-a`,
                            menuItemId: singleItems[0].id,
                            tablePosIndex: 1,
                        }),
                        row({
                            displayName: `${P}-row-b`,
                            menuItemId: singleItems[1].id,
                            tablePosIndex: 2,
                        }),
                    ],
                }),
            );
            expect(template.id).toBeDefined();
            expect(template.version).toBe(1);
            expect(template.businessId).toBe(business.id);
            expect(
                template.templateMenuItems.map((t) => t.displayName),
            ).toEqual([`${P}-row-c`, `${P}-row-a`, `${P}-row-b`]);
            createdIds = template.templateMenuItems.map((t) => t.id);

            const stored = await itemsOf(template.id);
            expect(stored.map((t) => t.id).sort()).toEqual(
                [...createdIds].sort(),
            );
        });

        it('updates kept items by id, creates new rows and deletes the ones left out', async () => {
            const [first, second, third] = createdIds;
            const updated = await templateService.update(
                template.id,
                await dtoOf(template.id, {
                    templateMenuItems: [
                        row({
                            id: second,
                            displayName: `${P}-row-a-renamed`,
                            menuItemId: singleItems[3].id,
                            tablePosIndex: 5,
                        }),
                        row({
                            displayName: `${P}-row-new`,
                            menuItemId: singleItems[1].id,
                            tablePosIndex: 6,
                        }),
                        row({
                            id: first,
                            displayName: `${P}-row-c`,
                            menuItemId: singleItems[2].id,
                            tablePosIndex: 3,
                        }),
                    ],
                }),
            );
            // an items-only change bumps the root's version
            expect(updated.version).toBe(2);
            const stored = await itemsOf(template.id);
            expect(stored).toHaveLength(3);
            const byId = new Map(stored.map((t) => [t.id, t]));
            expect(byId.get(second)).toEqual(
                expect.objectContaining({
                    displayName: `${P}-row-a-renamed`,
                    tablePosIndex: 5,
                    menuItem: expect.objectContaining({
                        id: singleItems[3].id,
                    }) as MenuItem,
                }),
            );
            expect(byId.get(first)?.displayName).toBe(`${P}-row-c`);
            expect(byId.has(third)).toBe(false);
            expect(
                await templateItemRepo.findOne({ where: { id: third } }),
            ).toBeNull();
        });

        it('a name change keeps the echoed items and bumps the version', async () => {
            const before = await itemsOf(template.id);
            const updated = await templateService.update(
                template.id,
                await dtoOf(template.id, {
                    name: `${P}-lifecycle-template-renamed`,
                }),
            );
            expect(updated.version).toBe(3);
            const reloaded = await templateRepo.findOneOrFail({
                where: { id: template.id },
            });
            expect(reloaded.name).toBe(`${P}-lifecycle-template-renamed`);
            expect(await itemsOf(template.id)).toEqual(before);
        });

        it('a stale version is VERSION_CONFLICT and leaves the template and its items untouched', async () => {
            const before = await itemsOf(template.id);
            await expect(
                templateService.update(
                    template.id,
                    await dtoOf(template.id, {
                        name: `${P}-stale`,
                        templateMenuItems: [],
                        version: 2,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await templateRepo.findOneOrFail({
                where: { id: template.id },
            });
            expect(after.name).toBe(`${P}-lifecycle-template-renamed`);
            expect(after.version).toBe(3);
            expect(await itemsOf(template.id)).toEqual(before);
        });

        it('deletes every item for []', async () => {
            await templateService.update(
                template.id,
                await dtoOf(template.id, { templateMenuItems: [] }),
            );
            expect(await itemsOf(template.id)).toHaveLength(0);
        });

        it('should remove template', async () => {
            await templateService.remove(template.id);
            await expect(templateService.findOne(template.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded template in findAll results', async () => {
        const result = await templateService.findAll({ limit: 100 });
        const found = result.items.find((t) => t.id === templates[1].id);
        expect(found).toBeDefined();
    });

    it('should find one template with relations', async () => {
        const result = await templateService.findOne(templates[2].id, [
            'templateMenuItems',
        ]);
        expect(result.id).toBe(templates[2].id);
        expect(Array.isArray(result.templateMenuItems)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(templateService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
