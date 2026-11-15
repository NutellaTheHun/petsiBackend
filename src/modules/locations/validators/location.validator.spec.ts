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
import { Tenant } from '../../tenants/entities/tenant.entity';
import { CreateLocationDto } from '../dto/create-location.dto';
import { UpdateLocationDto } from '../dto/update-location.dto';
import { Location } from '../entities/location.entity';
import { LocationTestUtil } from '../utils/location-test.util';
import { getLocationsTestingModule } from '../utils/locations-testing.module';
import { LocationValidator } from './location.validator';

const P = `t${Date.now()}`;

describe('location validator', () => {
    let testingUtil: LocationTestUtil;

    let validator: LocationValidator;
    let locationRepo: Repository<Location>;
    let tenantRepo: Repository<Tenant>;
    let businessRepo: Repository<Business>;

    let tenant: Tenant;
    let business: Business;
    let otherBusiness: Business;
    let locations: Location[];

    beforeAll(async () => {
        const module: TestingModule = await getLocationsTestingModule();
        testingUtil = module.get<LocationTestUtil>(LocationTestUtil);
        validator = module.get<LocationValidator>(LocationValidator);
        locationRepo = module.get(getRepositoryToken(Location));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        businessRepo = module.get(getRepositoryToken(Business));

        ({ tenant, business, locations } = await testingUtil.seedLocations(P));
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
    });

    afterAll(async () => {
        await locationRepo.delete(locations.map((l) => l.id));
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    describe('create', () => {
        it('passes with an existing business', async () => {
            const dto = plainToInstance(CreateLocationDto, {
                name: `${P}-new-location-name`,
                businessId: business.id,
            });

            expect(await validator.validateDto(dto, 'root')).toBeNull();
        });

        it('rejects a missing business with MISSING_PROPERTY', async () => {
            const dto = plainToInstance(CreateLocationDto, {
                name: `${P}-no-business`,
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

        it('rejects an unknown business with REFERENCE_NOT_FOUND', async () => {
            const dto = plainToInstance(CreateLocationDto, {
                name: `${P}-ghost-business`,
                businessId: 9_999_999,
            });

            const errors = await validator.validateDto(dto, 'root');
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                    'businessId',
                ]),
            );
        });
    });

    describe('update', () => {
        it('passes without a business', async () => {
            const dto = plainToInstance(UpdateLocationDto, {
                name: `${P}-updated-location-name`,
            });

            expect(
                await validator.validateDto(dto, locations[0].id),
            ).toBeNull();
        });

        it('passes when the same business is sent', async () => {
            const dto = plainToInstance(UpdateLocationDto, {
                name: `${P}-updated-location-name`,
                businessId: business.id,
            });

            expect(
                await validator.validateDto(dto, locations[0].id),
            ).toBeNull();
        });

        it('rejects moving the location to another business with IMMUTABLE_FIELD', async () => {
            const dto = plainToInstance(UpdateLocationDto, {
                name: `${P}-moved-location`,
                businessId: otherBusiness.id,
            });

            const errors = await validator.validateDto(dto, locations[0].id);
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
});
