import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { CreateBusinessDto } from '../dto/create-business.dto';
import { UpdateBusinessDto } from '../dto/update-business.dto';
import { Business } from '../entities/business.entity';
import { seedBusiness } from '../utils/business-test.util';
import { getBusinessesTestingModule } from '../utils/businesses-testing.module';
import { BusinessValidator } from './business.validator';

const P = `t${Date.now()}`;

describe('business validator', () => {
    let validator: BusinessValidator;
    let repo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;

    beforeAll(async () => {
        const module: TestingModule = await getBusinessesTestingModule();
        validator = module.get(BusinessValidator);
        repo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(repo, P);
        otherBusiness = await seedBusiness(repo, P, 'other-business');
    });

    afterAll(async () => {
        await repo.delete([business.id, otherBusiness.id]);
    });

    const duplicateName = createValidationErrorPayload(
        'ALREADY_EXISTS',
        undefined,
        ['name'],
    );

    it('accepts a create with a new name', async () => {
        const dto = plainToInstance(CreateBusinessDto, {
            name: `${P}-new-name`,
        });
        expect(await validator.validateDto(dto, 'root')).toBeNull();
    });

    it('rejects a create with an existing name', async () => {
        const dto = plainToInstance(CreateBusinessDto, {
            name: business.name,
        });
        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(errors, [], duplicateName);
    });

    it('accepts an update that keeps its own name', async () => {
        const dto = plainToInstance(UpdateBusinessDto, {
            name: business.name,
        });
        expect(await validator.validateDto(dto, business.id)).toBeNull();
    });

    it('rejects an update to another business name', async () => {
        const dto = plainToInstance(UpdateBusinessDto, {
            name: otherBusiness.name,
        });
        const errors = await validator.validateDto(dto, business.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(errors, [], duplicateName);
    });
});
