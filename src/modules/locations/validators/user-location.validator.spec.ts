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
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { RoleTestUtil } from '../../roles/utils/role-test.util';
import { User } from '../../users/entities/user.entities';
import { UserTestUtil } from '../../users/utils/user-test.util';
import { UserLocationDto } from '../dto/user-location.dto';
import { Location } from '../entities/location.entity';
import { UserLocation } from '../entities/user-location.entity';
import { getLocationsTestingModule } from '../utils/locations-testing.module';
import { LocationTestUtil } from '../utils/location-test.util';
import { UserLocationValidator } from './user-location.validator';

const P = `t${Date.now()}`;

describe('user location validator', () => {
    let locationTestUtil: LocationTestUtil;
    let userTestUtil: UserTestUtil;
    let roleTestUtil: RoleTestUtil;
    let testCtx: DatabaseTestContext;
    let requestContext: TestRequestContextService;

    let validator: UserLocationValidator;

    let location: Location;
    let otherLocation: Location;
    let userLocationRepo: Repository<UserLocation>;
    let users: User[];
    let roles: Role[];

    beforeAll(async () => {
        const module: TestingModule = await getLocationsTestingModule();
        locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);
        userTestUtil = module.get<UserTestUtil>(UserTestUtil);
        roleTestUtil = module.get<RoleTestUtil>(RoleTestUtil);
        validator = module.get<UserLocationValidator>(UserLocationValidator);
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        ({
            locations: [location, otherLocation],
        } = await locationTestUtil.seedLocations(P, 2));
        userLocationRepo = module.get(getRepositoryToken(UserLocation));
        ({ users } = await userTestUtil.seedUsers(P));
        ({ roles } = await roleTestUtil.seedRoles(P));

        requestContext.setContext({
            isOwner: false,
            locations: [{ locationId: location.id, roles: ['staff'] }],
        });
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('successfully validates create: no validation errors', async () => {
        const dto = plainToInstance(UserLocationDto, {
            userId: users[0].id,
            locationId: location.id,
            roleIds: [roles[0].id],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fails validate create: userId does not exist', async () => {
        const dto = plainToInstance(UserLocationDto, {
            userId: 9_999_999,
            locationId: location.id,
            roleIds: [roles[0].id],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'user',
            ]),
        );
    });

    it('fails validate create: a roleId does not exist', async () => {
        const dto = plainToInstance(UserLocationDto, {
            userId: users[0].id,
            locationId: location.id,
            roleIds: [9_999_999],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'roles',
            ]),
        );
    });

    describe('update', () => {
        let assignment: UserLocation;

        const loadStored = () =>
            userLocationRepo.findOneOrFail({
                where: { id: assignment.id },
                relations: ['user', 'roles'],
            });

        beforeEach(async () => {
            assignment = await userLocationRepo.save(
                userLocationRepo.create({
                    locationId: location.id,
                    user: { id: users[0].id },
                    roles: [],
                }),
            );
            testCtx.addCleanupFunction(async () => {
                await userLocationRepo.delete(assignment.id);
            });
        });

        it('successfully validates update: no validation errors', async () => {
            const dto = plainToInstance(UserLocationDto, {
                userId: users[0].id,
                locationId: location.id,
                roleIds: [roles[1].id],
            });

            const errors = await validator.validateDto(
                dto,
                assignment.id,
                await loadStored(),
            );
            expect(errors).toBeNull();
        });

        it('fails validate update: locationId cannot change', async () => {
            const dto = plainToInstance(UserLocationDto, {
                userId: users[0].id,
                locationId: otherLocation.id,
                roleIds: [roles[1].id],
            });

            const errors = await validator.validateDto(
                dto,
                assignment.id,
                await loadStored(),
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'locationId',
                ]),
            );
        });
    });
});
