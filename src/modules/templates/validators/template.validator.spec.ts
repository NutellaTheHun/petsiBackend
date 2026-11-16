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
import { MenuItemTestingUtil } from '../../menu-items/utils/menu-item-testing.util';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { NestedCreateTemplateMenuItemDto } from '../dto/template-menu-item/nested-create-template-menu-item.dto';
import { NestedUpdateTemplateMenuItemDto } from '../dto/template-menu-item/nested-update-template-menu-item.dto';
import { CreateTemplateDto } from '../dto/template/create-template.dto';
import { UpdateTemplateDto } from '../dto/template/update-template.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';
import { getTemplateTestingModule } from '../utils/template-testing.module';
import { TemplateTestingUtil } from '../utils/template-testing.util';
import { TemplateValidator } from './template.validator';

const P = `t${Date.now()}`;

describe('template validator', () => {
    let testingUtil: TemplateTestingUtil;
    let testCtx: DatabaseTestContext;

    let validator: TemplateValidator;
    let templateRepo: Repository<Template>;
    let templateItemRepo: Repository<TemplateMenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let itemRepo: Repository<MenuItem>;

    let templates: Template[];
    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let templateMenuItems: TemplateMenuItem[];

    let businessRepo: Repository<Business>;
    let business: Business;
    /** A second business, for per-business uniqueness and same-business edges. */
    let otherBusiness: Business;
    let other: Awaited<ReturnType<MenuItemTestingUtil['seedItems']>>;
    let otherTemplate: Template;

    beforeAll(async () => {
        const module: TestingModule = await getTemplateTestingModule();
        testingUtil = module.get<TemplateTestingUtil>(TemplateTestingUtil);
        validator = module.get<TemplateValidator>(TemplateValidator);

        templateRepo = module.get(getRepositoryToken(Template));
        templateItemRepo = module.get(getRepositoryToken(TemplateMenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        itemRepo = module.get(getRepositoryToken(MenuItem));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');

        ({
            templates,
            categories,
            sizes,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            templateMenuItems,
        } = await testingUtil.seedTemplateMenuItems(P, business.id));

        other = await module
            .get<MenuItemTestingUtil>(MenuItemTestingUtil)
            .seedItems(`${P}-other`, otherBusiness.id);
        otherTemplate = await templateRepo.save({
            name: `${P}-other-template`,
            businessId: otherBusiness.id,
        } as Template);
    });

    afterAll(async () => {
        await templateItemRepo.delete(templateMenuItems.map((t) => t.id));
        await templateRepo.delete([
            ...templates.map((t) => t.id),
            otherTemplate.id,
        ]);
        const allItems = [
            ...singleItems,
            ...fixedContainerItems,
            ...varContainerItems,
            ...other.singleItems,
            ...other.fixedContainerItems,
            ...other.varContainerItems,
        ];
        await itemRepo.delete(allItems.map((i) => i.id));
        await sizeRepo.delete([...sizes, ...other.sizes].map((s) => s.id));
        await categoryRepo.delete(
            [...categories, ...other.categories].map((c) => c.id),
        );
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    // Create Validation Tests
    it('successfully validate create: no validation errors', async () => {
        const dto: CreateTemplateDto = plainToInstance(CreateTemplateDto, {
            businessId: business.id,
            name: `${P}-new-template`,
            templateMenuItems: [
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c2',
                    displayName: `${P}-item-2`,
                    menuItemId: singleItems[1].id,
                    tablePosIndex: 2,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: CreateTemplateDto = plainToInstance(CreateTemplateDto, {
            businessId: business.id,
            name: templates[0].name,
            templateMenuItems: [],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate create: duplicate menu items on template menu items', async () => {
        const dto: CreateTemplateDto = plainToInstance(CreateTemplateDto, {
            businessId: business.id,
            name: `${P}-new-template-dup-item`,
            templateMenuItems: [
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c2',
                    displayName: `${P}-item-2`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 2,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                ['c1', 'c2'],
                ['templateMenuItems'],
            ),
        );
    });

    it('fail validate create: duplicate table position on template items', async () => {
        const dto: CreateTemplateDto = plainToInstance(CreateTemplateDto, {
            businessId: business.id,
            name: `${P}-new-template-dup-pos`,
            templateMenuItems: [
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c2',
                    displayName: `${P}-item-2`,
                    menuItemId: singleItems[1].id,
                    tablePosIndex: 1,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                ['c1', 'c2'],
                ['templateMenuItems'],
            ),
        );
    });

    it('fail validate create: nested template menu items validator errors: positional index cannot be less than 0', async () => {
        const dto: CreateTemplateDto = plainToInstance(CreateTemplateDto, {
            businessId: business.id,
            name: `${P}-new-template-bad-pos`,
            templateMenuItems: [
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: -1,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', id: 'c1' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'tablePosIndex',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update: no validation errors', async () => {
        const templateToUpdate = await templateRepo.findOneOrFail({
            where: { id: templates[0].id },
            relations: ['templateMenuItems', 'templateMenuItems.menuItem'],
        });

        const dto: UpdateTemplateDto = plainToInstance(UpdateTemplateDto, {
            name: `${P}-updated-template`,
            templateMenuItems: [
                plainToInstance(NestedUpdateTemplateMenuItemDto, {
                    id: templateToUpdate.templateMenuItems[0].id,
                    tablePosIndex: 500,
                    displayName: `${P}-updated-item`,
                    menuItemId:
                        templateToUpdate.templateMenuItems[0].menuItem.id,
                }),
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-new-item`,
                    menuItemId: singleItems[2].id,
                    tablePosIndex: 501,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, templateToUpdate.id);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const dto: UpdateTemplateDto = plainToInstance(UpdateTemplateDto, {
            name: templates[1].name,
            templateMenuItems: [],
        });

        const errors = await validator.validateDto(dto, templates[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: duplicate menu items on template menu items', async () => {
        const dto: UpdateTemplateDto = plainToInstance(UpdateTemplateDto, {
            name: templates[0].name,
            templateMenuItems: [
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c2',
                    displayName: `${P}-item-2`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 2,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, templates[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                ['c1', 'c2'],
                ['templateMenuItems'],
            ),
        );
    });

    it('fail validate update: duplicate table position on template items', async () => {
        const dto: UpdateTemplateDto = plainToInstance(UpdateTemplateDto, {
            name: templates[0].name,
            templateMenuItems: [
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c2',
                    displayName: `${P}-item-2`,
                    menuItemId: singleItems[1].id,
                    tablePosIndex: 1,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, templates[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload(
                'DUPLICATE_ITEMS',
                ['c1', 'c2'],
                ['templateMenuItems'],
            ),
        );
    });

    it('fail validate update: nested template menu items validator errors: positional index cannot be less than 0', async () => {
        const dto: UpdateTemplateDto = plainToInstance(UpdateTemplateDto, {
            name: templates[0].name,
            templateMenuItems: [
                plainToInstance(NestedCreateTemplateMenuItemDto, {
                    createId: 'c1',
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: -1,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, templates[0].id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', id: 'c1' }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'tablePosIndex',
            ]),
        );
    });

    describe('nested id ownership', () => {
        const loadTemplate = (id: number) =>
            templateRepo.findOneOrFail({
                where: { id },
                relations: ['templateMenuItems', 'templateMenuItems.menuItem'],
            });

        it('fail validate update: nested template menu item id does not exist', async () => {
            const templateToUpdate = await loadTemplate(templates[0].id);

            const dto: UpdateTemplateDto = plainToInstance(UpdateTemplateDto, {
                templateMenuItems: [
                    plainToInstance(NestedUpdateTemplateMenuItemDto, {
                        id: 9_999_999,
                        tablePosIndex: 600,
                        displayName: `${P}-missing-item`,
                        menuItemId: singleItems[3].id,
                    }),
                ],
            });

            const errors = await validator.validateDto(
                dto,
                templateToUpdate.id,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'templateMenuItems', id: 9_999_999 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'id',
                ]),
            );
        });

        it('fail validate update: nested template menu item id belongs to another template', async () => {
            const templateToUpdate = await loadTemplate(templates[0].id);
            const other = await loadTemplate(templates[1].id);
            const foreign = other.templateMenuItems[0];

            const dto: UpdateTemplateDto = plainToInstance(UpdateTemplateDto, {
                templateMenuItems: [
                    plainToInstance(NestedUpdateTemplateMenuItemDto, {
                        id: foreign.id,
                        tablePosIndex: 601,
                        displayName: foreign.displayName,
                        menuItemId: foreign.menuItem.id,
                    }),
                ],
            });

            const errors = await validator.validateDto(
                dto,
                templateToUpdate.id,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'templateMenuItems', id: foreign.id }],
                createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                    'id',
                ]),
            );
        });
    });

    describe('business partitioning', () => {
        it('successfully validate create: same name in another business', async () => {
            const dto = plainToInstance(CreateTemplateDto, {
                businessId: otherBusiness.id,
                name: templates[0].name,
                templateMenuItems: [],
            });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });

        it('fail validate create: businessId missing', async () => {
            const dto = plainToInstance(CreateTemplateDto, {
                name: `${P}-no-business`,
                templateMenuItems: [],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('MISSING_PROPERTY', undefined, [
                    'businessId',
                ]),
            );
        });

        it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
            const dto = plainToInstance(UpdateTemplateDto, {
                businessId: otherBusiness.id,
            });
            const errors = await validator.validateDto(dto, templates[0].id);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'businessId',
                ]),
            );
        });

        it('fail validate create: template item menu item from another business', async () => {
            const dto = plainToInstance(CreateTemplateDto, {
                businessId: business.id,
                name: `${P}-foreign-item-template`,
                templateMenuItems: [
                    plainToInstance(NestedCreateTemplateMenuItemDto, {
                        createId: 'c1',
                        displayName: `${P}-foreign-row`,
                        menuItemId: other.singleItems[0].id,
                        tablePosIndex: 1,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'templateMenuItems', id: 'c1' }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'menuItem',
                ]),
            );
        });

        it('fail validate update: template item menu item from another business', async () => {
            const dto = plainToInstance(UpdateTemplateDto, {
                templateMenuItems: [
                    plainToInstance(NestedCreateTemplateMenuItemDto, {
                        createId: 'c1',
                        displayName: `${P}-foreign-row-upd`,
                        menuItemId: other.singleItems[0].id,
                        tablePosIndex: 700,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, templates[0].id);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'templateMenuItems', id: 'c1' }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'menuItem',
                ]),
            );
        });

        it('successfully validate create: template item display name reused in another business', async () => {
            const dto = plainToInstance(CreateTemplateDto, {
                businessId: otherBusiness.id,
                name: `${P}-other-display-template`,
                templateMenuItems: [
                    plainToInstance(NestedCreateTemplateMenuItemDto, {
                        createId: 'c1',
                        displayName: templateMenuItems[0].displayName,
                        menuItemId: other.singleItems[0].id,
                        tablePosIndex: 1,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });

        it('fail validate create: template item display name reused in the same business', async () => {
            const dto = plainToInstance(CreateTemplateDto, {
                businessId: business.id,
                name: `${P}-same-display-template`,
                templateMenuItems: [
                    plainToInstance(NestedCreateTemplateMenuItemDto, {
                        createId: 'c1',
                        displayName: templateMenuItems[0].displayName,
                        menuItemId: singleItems[0].id,
                        tablePosIndex: 1,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'templateMenuItems', id: 'c1' }],
                createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                    'displayName',
                ]),
            );
        });
    });
});
