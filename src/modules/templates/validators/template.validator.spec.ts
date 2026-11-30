import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MenuItemTestingUtil } from '../../menu-items/utils/menu-item-testing.util';
import { TemplateMenuItemRowDto } from '../dto/template-menu-item/template-menu-item-row.dto';
import { TemplateDto } from '../dto/template/template.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';
import { templateToDto } from '../utils/entity-transformers/template.dto.transformer';
import { templateMenuItemToRowDto } from '../utils/entity-transformers/template-menu-item.dto.transformer';
import { getTemplateTestingModule } from '../utils/template-testing.module';
import { TemplateTestingUtil } from '../utils/template-testing.util';
import { TemplateValidator } from './template.validator';

const P = `t${Date.now()}`;

describe('template validator', () => {
    let testingUtil: TemplateTestingUtil;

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
    /** Template A as `ServiceBase.update` loads it (with its items). */
    let storedA: Template;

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
        storedA = await templateRepo.findOneOrFail({
            where: { id: templates[0].id },
            relations: ['templateMenuItems', 'templateMenuItems.menuItem'],
        });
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

    /** Template A's full DTO, with `merge` applied. */
    const updateOfA = (merge: Partial<TemplateDto> = {}) =>
        templateToDto(storedA, merge);

    const row = (fields: {
        id?: number;
        displayName: string;
        menuItemId: number;
        tablePosIndex: number;
    }) => plainToInstance(TemplateMenuItemRowDto, fields);

    /** Template A's current items, as echo rows. */
    const itemsOfA = () =>
        templateMenuItems.filter(
            (t) => t.parentTemplate.id === templates[0].id,
        );
    const echoA = () => itemsOfA().map((t) => templateMenuItemToRowDto(t));

    // Create Validation Tests
    it('successfully validate create: no validation errors', async () => {
        const dto = plainToInstance(TemplateDto, {
            businessId: business.id,
            name: `${P}-new-template`,
            templateMenuItems: [
                row({
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                row({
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
        const dto = plainToInstance(TemplateDto, {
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

    it('fail validate create: a row id is INCONSISTENT_STATE at its index', async () => {
        const stolen = templateMenuItems[0];
        const dto = plainToInstance(TemplateDto, {
            businessId: business.id,
            name: `${P}-create-with-id`,
            templateMenuItems: [
                row({
                    displayName: `${P}-fresh`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                row({
                    id: stolen.id,
                    displayName: `${P}-stolen`,
                    menuItemId: singleItems[1].id,
                    tablePosIndex: 2,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', index: 1 }],
            createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                'id',
            ]),
        );
    });

    it('fail validate create: duplicate menu items are DUPLICATE_ITEMS with indexes', async () => {
        const dto = plainToInstance(TemplateDto, {
            businessId: business.id,
            name: `${P}-new-template-dup-item`,
            templateMenuItems: [
                row({
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                row({
                    displayName: `${P}-item-2`,
                    menuItemId: singleItems[1].id,
                    tablePosIndex: 2,
                }),
                row({
                    displayName: `${P}-item-3`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 3,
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
                undefined,
                ['templateMenuItems'],
                [0, 2],
            ),
        );
    });

    it('fail validate create: duplicate table positions are DUPLICATE_ITEMS with indexes', async () => {
        const dto = plainToInstance(TemplateDto, {
            businessId: business.id,
            name: `${P}-new-template-dup-pos`,
            templateMenuItems: [
                row({
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                row({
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
                undefined,
                ['templateMenuItems'],
                [0, 1],
            ),
        );
    });

    it('fail validate create: duplicate display names are DUPLICATE_ITEMS with indexes', async () => {
        const dto = plainToInstance(TemplateDto, {
            businessId: business.id,
            name: `${P}-new-template-dup-display`,
            templateMenuItems: [
                row({
                    displayName: `${P}-same-label`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                row({
                    displayName: `${P}-same-label`,
                    menuItemId: singleItems[1].id,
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
                undefined,
                ['templateMenuItems'],
                [0, 1],
            ),
        );
    });

    it('fail validate create: a non-positive table position is OUT_OF_RANGE at its index', async () => {
        const dto = plainToInstance(TemplateDto, {
            businessId: business.id,
            name: `${P}-new-template-bad-pos`,
            templateMenuItems: [
                row({
                    displayName: `${P}-item-1`,
                    menuItemId: singleItems[0].id,
                    tablePosIndex: 1,
                }),
                row({
                    displayName: `${P}-item-2`,
                    menuItemId: singleItems[1].id,
                    tablePosIndex: -1,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', index: 1 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'tablePosIndex',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update: echoed rows plus a new row', async () => {
        const dto = updateOfA({
            name: `${P}-updated-template`,
            templateMenuItems: [
                ...echoA(),
                row({
                    displayName: `${P}-new-item`,
                    menuItemId: singleItems[5].id,
                    tablePosIndex: 501,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, storedA.id, storedA);
        expect(errors).toBeNull();
    });

    it('successfully validate update: rows may swap display names and positions within the template', async () => {
        const [a, b, c] = itemsOfA();
        const dto = updateOfA({
            templateMenuItems: [
                templateMenuItemToRowDto(a, {
                    displayName: b.displayName,
                    tablePosIndex: b.tablePosIndex,
                }),
                templateMenuItemToRowDto(b, {
                    displayName: a.displayName,
                    tablePosIndex: a.tablePosIndex,
                }),
                // a new row taking the display name of the item it replaces
                row({
                    displayName: c.displayName,
                    menuItemId: singleItems[5].id,
                    tablePosIndex: c.tablePosIndex,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, storedA.id, storedA);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const dto = updateOfA({
            name: templates[1].name,
            templateMenuItems: [],
        });

        const errors = await validator.validateDto(dto, storedA.id, storedA);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: a row id from another template is INVALID_REFERENCE at its index', async () => {
        const [foreign] = templateMenuItems.filter(
            (t) => t.parentTemplate.id === templates[1].id,
        );
        const dto = updateOfA({
            templateMenuItems: [
                ...echoA(),
                templateMenuItemToRowDto(foreign, {
                    displayName: `${P}-foreign-echo`,
                    menuItemId: singleItems[5].id,
                    tablePosIndex: 601,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, storedA.id, storedA);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', index: 3 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
    });

    it('fail validate update: a row id that does not exist is INVALID_REFERENCE at its index', async () => {
        const dto = updateOfA({
            templateMenuItems: [
                row({
                    id: 9_999_999,
                    displayName: `${P}-missing-item`,
                    menuItemId: singleItems[5].id,
                    tablePosIndex: 600,
                }),
            ],
        });

        const errors = await validator.validateDto(dto, storedA.id, storedA);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', index: 0 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
    });

    it('fail validate update: a field error on an existing row is reported at its index', async () => {
        const [a, b] = itemsOfA();
        const dto = updateOfA({
            templateMenuItems: [
                templateMenuItemToRowDto(a),
                templateMenuItemToRowDto(b, { tablePosIndex: 0 }),
            ],
        });

        const errors = await validator.validateDto(dto, storedA.id, storedA);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', index: 1 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'tablePosIndex',
            ]),
        );
    });

    describe('business partitioning', () => {
        it('successfully validate create: same name in another business', async () => {
            const dto = plainToInstance(TemplateDto, {
                businessId: otherBusiness.id,
                name: templates[0].name,
                templateMenuItems: [],
            });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });

        it('fail validate create: businessId missing', async () => {
            const dto = plainToInstance(TemplateDto, {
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

        it('successfully validate update: an echoed businessId passes', async () => {
            const errors = await validator.validateDto(
                updateOfA(),
                storedA.id,
                storedA,
            );
            expect(errors).toBeNull();
        });

        it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
            const dto = updateOfA({
                businessId: otherBusiness.id,
            });
            const errors = await validator.validateDto(
                dto,
                storedA.id,
                storedA,
            );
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
            const dto = plainToInstance(TemplateDto, {
                businessId: business.id,
                name: `${P}-foreign-item-template`,
                templateMenuItems: [
                    row({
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
                [{ prop: 'templateMenuItems', index: 0 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'menuItem',
                ]),
            );
        });

        it('fail validate update: template item menu item from another business', async () => {
            const dto = updateOfA({
                templateMenuItems: [
                    ...echoA(),
                    row({
                        displayName: `${P}-foreign-row-upd`,
                        menuItemId: other.singleItems[0].id,
                        tablePosIndex: 700,
                    }),
                ],
            });
            const errors = await validator.validateDto(
                dto,
                storedA.id,
                storedA,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'templateMenuItems', index: 3 }],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'menuItem',
                ]),
            );
        });

        it('successfully validate create: template item display name reused in another business', async () => {
            const dto = plainToInstance(TemplateDto, {
                businessId: otherBusiness.id,
                name: `${P}-other-display-template`,
                templateMenuItems: [
                    row({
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
            const dto = plainToInstance(TemplateDto, {
                businessId: business.id,
                name: `${P}-same-display-template`,
                templateMenuItems: [
                    row({
                        displayName: `${P}-unique-label`,
                        menuItemId: singleItems[1].id,
                        tablePosIndex: 1,
                    }),
                    row({
                        displayName: templateMenuItems[0].displayName,
                        menuItemId: singleItems[0].id,
                        tablePosIndex: 2,
                    }),
                ],
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [{ prop: 'templateMenuItems', index: 1 }],
                createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                    'displayName',
                ]),
            );
        });
    });
});
