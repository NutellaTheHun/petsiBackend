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
import { LabelTypeDto } from '../dto/label-type/label-type.dto';
import { LabelType } from '../entities/label-type.entity';
import { labelTypeToDto } from '../utils/entity-transformers/label-type.dto.transformer';
import { getLabelsTestingModule } from '../utils/label-testing.module';
import { LabelTestingUtil } from '../utils/label-testing.util';
import { LabelTypeValidator } from './label-type.validator';

const P = `t${Date.now()}`;

describe('label type validator', () => {
    let testingUtil: LabelTestingUtil;
    let testCtx: DatabaseTestContext;

    let validator: LabelTypeValidator;
    let typeRepo: Repository<LabelType>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let labelTypes: LabelType[];

    beforeAll(async () => {
        const module: TestingModule = await getLabelsTestingModule();
        testingUtil = module.get<LabelTestingUtil>(LabelTestingUtil);
        validator = module.get<LabelTypeValidator>(LabelTypeValidator);
        typeRepo = module.get(getRepositoryToken(LabelType));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ labelTypes } = await testingUtil.seedLabelTypes(P, business.id));
    });

    afterAll(async () => {
        await typeRepo.delete(labelTypes.map((t) => t.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    // Create Validation Tests
    it('successfully validate create with no validation errors', async () => {
        const dto: LabelTypeDto = plainToInstance(LabelTypeDto, {
            businessId: business.id,
            name: `${P}-new-type`,
            length: 400,
            width: 200,
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: LabelTypeDto = plainToInstance(LabelTypeDto, {
            businessId: business.id,
            name: labelTypes[0].name,
            length: 400,
            width: 200,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('successfully validate create: same name in another business', async () => {
        const dto = plainToInstance(LabelTypeDto, {
            businessId: otherBusiness.id,
            name: labelTypes[0].name,
            length: 400,
            width: 200,
        });
        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: businessId missing', async () => {
        const dto = plainToInstance(LabelTypeDto, {
            name: `${P}-no-business`,
            length: 400,
            width: 200,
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

    it('fail validate create: length with value 0', async () => {
        const dto: LabelTypeDto = plainToInstance(LabelTypeDto, {
            businessId: business.id,
            name: `${P}-new-type`,
            length: 0,
            width: 200,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['length']),
        );
    });

    it('fail validate create: width with value 0', async () => {
        const dto: LabelTypeDto = plainToInstance(LabelTypeDto, {
            businessId: business.id,
            name: `${P}-new-type`,
            length: 400,
            width: 0,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['width']),
        );
    });

    // Update Validation Tests: the full DTO against the stored label type
    it('successfully validate update with no validation errors', async () => {
        const stored = labelTypes[0];
        const dto = labelTypeToDto(stored, {
            name: `${P}-type-updated`,
            length: 500,
            width: 300,
        });

        const errors = await validator.validateDto(dto, stored.id, stored);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const stored = labelTypes[0];
        const dto = labelTypeToDto(stored, { name: labelTypes[1].name });

        const errors = await validator.validateDto(dto, stored.id, stored);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate update: length with value 0', async () => {
        const stored = labelTypes[0];
        const dto = labelTypeToDto(stored, { length: 0 });

        const errors = await validator.validateDto(dto, stored.id, stored);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['length']),
        );
    });

    it('fail validate update: width with value 0', async () => {
        const stored = labelTypes[0];
        const dto = labelTypeToDto(stored, { width: 0 });

        const errors = await validator.validateDto(dto, stored.id, stored);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, ['width']),
        );
    });

    it('successfully validate update: an echoed businessId passes', async () => {
        const stored = labelTypes[2];
        const errors = await validator.validateDto(
            labelTypeToDto(stored),
            stored.id,
            stored,
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: businessId change is IMMUTABLE_FIELD', async () => {
        const stored = labelTypes[2];
        const dto = labelTypeToDto(stored, { businessId: otherBusiness.id });
        const errors = await validator.validateDto(dto, stored.id, stored);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'businessId',
            ]),
        );
    });
});
