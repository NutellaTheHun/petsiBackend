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
import { CreateTemplateMenuItemDto } from '../dto/template-menu-item/create-template-menu-item.dto';
import { UpdateTemplateMenuItemDto } from '../dto/template-menu-item/update-template-menu-item.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';
import { getTemplateTestingModule } from '../utils/template-testing.module';
import { TemplateTestingUtil } from '../utils/template-testing.util';
import { TemplateMenuItemValidator } from './template-menu-item.validator';

const P = `t${Date.now()}`;

describe('template menu item validator', () => {
    let testingUtil: TemplateTestingUtil;
    let testCtx: DatabaseTestContext;

    let validator: TemplateMenuItemValidator;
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
        validator = module.get<TemplateMenuItemValidator>(
            TemplateMenuItemValidator,
        );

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
        const dto: CreateTemplateMenuItemDto = plainToInstance(
            CreateTemplateMenuItemDto,
            {
                displayName: `${P}-new-row`,
                tablePosIndex: 1,
                menuItemId: singleItems[0].id,
                parentTemplateId: templates[0].id,
            },
        );

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: positional index cannot be less than 0', async () => {
        const dto: CreateTemplateMenuItemDto = plainToInstance(
            CreateTemplateMenuItemDto,
            {
                displayName: `${P}-new-row-bad-pos`,
                tablePosIndex: -1,
                menuItemId: singleItems[0].id,
                parentTemplateId: templates[0].id,
            },
        );

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'tablePosIndex',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update: no validation errors', async () => {
        const dto: UpdateTemplateMenuItemDto = plainToInstance(
            UpdateTemplateMenuItemDto,
            {
                tablePosIndex: 500,
                menuItemId: singleItems[1].id,
                displayName: `${P}-updated-row`,
            },
        );

        const errors = await validator.validateDto(
            dto,
            templateMenuItems[0].id,
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: positional index cannot be less than 0', async () => {
        const dto: UpdateTemplateMenuItemDto = plainToInstance(
            UpdateTemplateMenuItemDto,
            {
                tablePosIndex: -1,
                displayName: `${P}-updated-row-bad-pos`,
                menuItemId: templateMenuItems[0].menuItem.id,
            },
        );

        const errors = await validator.validateDto(
            dto,
            templateMenuItems[0].id,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'tablePosIndex',
            ]),
        );
    });

    describe('business partitioning', () => {
        it('fail validate create: menu item from another business than the parent template', async () => {
            const dto = plainToInstance(CreateTemplateMenuItemDto, {
                displayName: `${P}-foreign-row`,
                tablePosIndex: 1,
                menuItemId: other.singleItems[0].id,
                parentTemplateId: templates[0].id,
            });
            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'menuItem',
                ]),
            );
        });

        it('fail validate update: menu item from another business than the stored parent template', async () => {
            const dto = plainToInstance(UpdateTemplateMenuItemDto, {
                menuItemId: other.singleItems[0].id,
            });
            const errors = await validator.validateDto(
                dto,
                templateMenuItems[0].id,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'menuItem',
                ]),
            );
        });

        it('successfully validate create: menu item in the other template business', async () => {
            const dto = plainToInstance(CreateTemplateMenuItemDto, {
                displayName: `${P}-other-row`,
                tablePosIndex: 1,
                menuItemId: other.singleItems[0].id,
                parentTemplateId: otherTemplate.id,
            });
            const errors = await validator.validateDto(dto, 'root');
            expect(errors).toBeNull();
        });
    });
});
