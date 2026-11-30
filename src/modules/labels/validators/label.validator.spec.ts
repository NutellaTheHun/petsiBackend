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
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MenuItemTestingUtil } from '../../menu-items/utils/menu-item-testing.util';
import { LabelDto } from '../dto/label/label.dto';
import { LabelType } from '../entities/label-type.entity';
import { Label } from '../entities/label.entity';
import { labelToDto } from '../utils/entity-transformers/label.dto.transformer';
import { getLabelsTestingModule } from '../utils/label-testing.module';
import { LabelTestingUtil } from '../utils/label-testing.util';
import { LabelValidator } from './label.validator';

const P = `t${Date.now()}`;

describe('label validator', () => {
    let testingUtil: LabelTestingUtil;
    let testCtx: DatabaseTestContext;

    let validator: LabelValidator;
    let labelRepo: Repository<Label>;
    let labelTypeRepo: Repository<LabelType>;
    let itemRepo: Repository<MenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    /** A second business, for the same-business edges. */
    let otherBusiness: Business;
    let other: Awaited<ReturnType<MenuItemTestingUtil['seedItems']>>;
    let otherLabelType: LabelType;

    let labelTypes: LabelType[];
    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let labels: Label[];

    beforeAll(async () => {
        const module: TestingModule = await getLabelsTestingModule();
        testingUtil = module.get<LabelTestingUtil>(LabelTestingUtil);
        validator = module.get<LabelValidator>(LabelValidator);

        labelRepo = module.get(getRepositoryToken(Label));
        labelTypeRepo = module.get(getRepositoryToken(LabelType));
        itemRepo = module.get(getRepositoryToken(MenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');

        ({
            labelTypes,
            categories,
            sizes,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            labels,
        } = await testingUtil.seedLabels(P, business.id));

        other = await module
            .get<MenuItemTestingUtil>(MenuItemTestingUtil)
            .seedItems(`${P}-other`, otherBusiness.id);
        otherLabelType = await labelTypeRepo.save({
            name: `${P}-other-type`,
            length: 100,
            width: 100,
            businessId: otherBusiness.id,
        } as LabelType);
    });

    afterAll(async () => {
        await labelRepo.delete(labels.map((l) => l.id));
        await labelTypeRepo.delete([
            ...labelTypes.map((t) => t.id),
            otherLabelType.id,
        ]);
        await itemRepo.delete([
            ...fixedContainerItems.map((i) => i.id),
            ...varContainerItems.map((i) => i.id),
            ...singleItems.map((i) => i.id),
            ...other.fixedContainerItems.map((i) => i.id),
            ...other.varContainerItems.map((i) => i.id),
            ...other.singleItems.map((i) => i.id),
        ]);
        await categoryRepo.delete([
            ...categories.map((c) => c.id),
            ...other.categories.map((c) => c.id),
        ]);
        await sizeRepo.delete([
            ...sizes.map((s) => s.id),
            ...other.sizes.map((s) => s.id),
        ]);
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** The stored label as `ServiceBase.update` loads it. */
    async function loadLabel(id: number): Promise<Label> {
        return labelRepo.findOneOrFail({
            where: { id },
            relations: ['menuItem', 'labelType'],
        });
    }

    // Create Validation Tests
    it('successfully validate create with no validation errors', async () => {
        // labels[0] pairs singleItems[0] with labelTypes[0]; labelTypes[1] is unused for singleItems[0]
        const dto: LabelDto = plainToInstance(LabelDto, {
            imageUrl: `${P}-new-label.png`,
            menuItemId: singleItems[0].id,
            labelTypeId: labelTypes[1].id,
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: labelType does not exist', async () => {
        const dto: LabelDto = plainToInstance(LabelDto, {
            imageUrl: `${P}-missing-type-label.png`,
            menuItemId: singleItems[0].id,
            labelTypeId: 9_999_999,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'labelType',
            ]),
        );
    });

    it('fail validate create: labelType and menuItem already exists for this item.', async () => {
        const existingLabel = labels[0];

        const dto: LabelDto = plainToInstance(LabelDto, {
            imageUrl: `${P}-colliding-label.png`,
            menuItemId: existingLabel.menuItem.id,
            labelTypeId: existingLabel.labelType.id,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                'labelType',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update with no validation errors', async () => {
        const stored = await loadLabel(labels[0].id);

        // singleItems[1] with labelTypes[2] is unused
        const dto = labelToDto(stored, {
            imageUrl: `${P}-updated-label.png`,
            menuItemId: singleItems[1].id,
            labelTypeId: labelTypes[2].id,
        });

        const errors = await validator.validateDto(dto, stored.id, stored);
        expect(errors).toBeNull();
    });

    it('fail validate update: labelType and menuItem already exists for this item.', async () => {
        const stored = await loadLabel(labels[0].id);
        const existingLabel = labels[1];

        const dto = labelToDto(stored, {
            menuItemId: existingLabel.menuItem.id,
            labelTypeId: existingLabel.labelType.id,
        });

        const errors = await validator.validateDto(dto, stored.id, stored);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                'labelType',
            ]),
        );
    });

    describe('same-business edges', () => {
        it('fail validate create: labelType from another business', async () => {
            const dto = plainToInstance(LabelDto, {
                imageUrl: `${P}-cross-type.png`,
                menuItemId: singleItems[0].id,
                labelTypeId: otherLabelType.id,
            });

            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'labelType',
                ]),
            );
        });

        it('fail validate create: menuItem from another business than the labelType', async () => {
            const dto = plainToInstance(LabelDto, {
                imageUrl: `${P}-cross-item.png`,
                menuItemId: other.singleItems[0].id,
                labelTypeId: labelTypes[0].id,
            });

            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'labelType',
                ]),
            );
        });

        it('fail validate update: labelType alone moved to another business', async () => {
            const stored = await loadLabel(labels[0].id);
            const dto = labelToDto(stored, { labelTypeId: otherLabelType.id });

            const errors = await validator.validateDto(dto, stored.id, stored);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'labelType',
                ]),
            );
        });

        it('fail validate update: menuItem alone moved to another business', async () => {
            const stored = await loadLabel(labels[0].id);
            const dto = labelToDto(stored, {
                menuItemId: other.singleItems[0].id,
            });

            const errors = await validator.validateDto(dto, stored.id, stored);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'menuItem',
                ]),
            );
        });

        it('validate update: menuItem alone moved within the business', async () => {
            // labels[0] pairs singleItems[0] with labelTypes[0]; singleItems[1]
            // is not paired with labelTypes[0] by seedLabels.
            const stored = await loadLabel(labels[0].id);
            const dto = labelToDto(stored, { menuItemId: singleItems[1].id });

            const errors = await validator.validateDto(dto, stored.id, stored);
            expect(errors).toBeNull();
        });

        it('validate update: an echo passes', async () => {
            const stored = await loadLabel(labels[0].id);
            const errors = await validator.validateDto(
                labelToDto(stored),
                stored.id,
                stored,
            );
            expect(errors).toBeNull();
        });
    });
});
