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
import { LocationDto } from '../dto/location.dto';
import { Location } from '../entities/location.entity';
import { locationToDto } from '../utils/entity-transformers/location.dto.transformer';
import { LocationTestUtil } from '../utils/location-test.util';
import { getLocationsTestingModule } from '../utils/locations-testing.module';
import { LocationValidator } from './location.validator';

const P = `t${Date.now()}`;

describe('location validator', () => {
    let testingUtil: LocationTestUtil;

    let validator: LocationValidator;
    let locationRepo: Repository<Location>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let locations: Location[];

    beforeAll(async () => {
        const module: TestingModule = await getLocationsTestingModule();
        testingUtil = module.get<LocationTestUtil>(LocationTestUtil);
        validator = module.get<LocationValidator>(LocationValidator);
        locationRepo = module.get(getRepositoryToken(Location));
        businessRepo = module.get(getRepositoryToken(Business));

        ({ business, locations } = await testingUtil.seedLocations(P));
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
    });

    afterAll(async () => {
        await locationRepo.delete(locations.map((l) => l.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    describe('create', () => {
        it('passes with an existing business', async () => {
            const dto = plainToInstance(LocationDto, {
                name: `${P}-new-location-name`,
                businessId: business.id,
                address: null,
                phoneNumber: null,
                email: null,
            });

            expect(await validator.validateDto(dto, 'root')).toBeNull();
        });

        it('rejects an unknown business with REFERENCE_NOT_FOUND', async () => {
            const dto = plainToInstance(LocationDto, {
                name: `${P}-ghost-business`,
                businessId: 9_999_999,
                address: null,
                phoneNumber: null,
                email: null,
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
        it('passes when the same business is echoed', async () => {
            const dto = locationToDto(locations[0], {
                name: `${P}-updated-location-name`,
            });

            expect(
                await validator.validateDto(dto, locations[0].id, locations[0]),
            ).toBeNull();
        });

        it('rejects moving the location to another business with IMMUTABLE_FIELD', async () => {
            const dto = locationToDto(locations[0], {
                name: `${P}-moved-location`,
                businessId: otherBusiness.id,
            });

            const errors = await validator.validateDto(
                dto,
                locations[0].id,
                locations[0],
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
    });
});
