import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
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
import { userLocationToDto } from '../utils/entity-transformers/user-location.dto.transformer';
import { getLocationsTestingModule } from '../utils/locations-testing.module';
import { LocationTestUtil } from '../utils/location-test.util';
import { UserLocationService } from './user-location.service';

class TestableUserLocationService extends UserLocationService {
    async createEntityForTest(
        dto: UserLocationDto,
        manager: EntityManager,
    ): Promise<UserLocation> {
        return this.createEntity(dto, manager);
    }
    async updateEntityForTest(
        dto: UserLocationDto,
        entity: UserLocation,
        manager: EntityManager,
    ): Promise<void> {
        return this.updateEntity(dto, manager, entity);
    }
}

const P = `t${Date.now()}`;

describe('user location service', () => {
    let locationTestUtil: LocationTestUtil;
    let userTestUtil: UserTestUtil;
    let roleTestUtil: RoleTestUtil;
    let service: TestableUserLocationService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let userLocationRepo: Repository<UserLocation>;
    let requestContext: TestRequestContextService;
    let locationA: Location;
    let locationB: Location;
    let otherBusinessLocation: Location;

    let users: User[];
    let roles: Role[];

    let assignments: UserLocation[];
    let otherLocationAssignment: UserLocation;

    const setNormalContext = () =>
        requestContext.setContext({
            isOwner: false,
            locations: [{ locationId: locationA.id, roles: ['staff'] }],
        });

    beforeAll(async () => {
        const module: TestingModule = await getLocationsTestingModule({
            userLocationServiceClass: TestableUserLocationService,
        });
        locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);
        userTestUtil = module.get<UserTestUtil>(UserTestUtil);
        roleTestUtil = module.get<RoleTestUtil>(RoleTestUtil);
        service = module.get<TestableUserLocationService>(UserLocationService);
        dataSource = module.get(DataSource);
        userLocationRepo = module.get(getRepositoryToken(UserLocation));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        ({
            locations: [locationA, locationB],
        } = await locationTestUtil.seedLocations(P, 2));
        ({
            locations: [otherBusinessLocation],
        } = await locationTestUtil.seedLocations(`${P}-other`, 1));

        ({ users } = await userTestUtil.seedUsers(P));
        ({ roles } = await roleTestUtil.seedRoles(P));

        setNormalContext();

        assignments = [];
        for (let i = 0; i < 3; i++) {
            assignments.push(
                await userLocationRepo.save({
                    locationId: locationA.id,
                    user: users[i],
                    roles: [roles[i % roles.length]],
                } as UserLocation),
            );
        }

        otherLocationAssignment = await userLocationRepo.save({
            locationId: locationB.id,
            user: users[3],
            roles: [roles[0]],
        } as UserLocation);
    });

    afterAll(async () => {
        await userLocationRepo.delete([
            ...assignments.map((a) => a.id),
            otherLocationAssignment.id,
        ]);
        await userTestUtil.deleteUsers(users);
        await roleTestUtil.deleteRoles(roles);
        await locationTestUtil.deleteLocations(P, [
            locationA,
            locationB,
            otherBusinessLocation,
        ]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        setNormalContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('assignment lifecycle', () => {
        let assignment: UserLocation;

        it('should create assignment', async () => {
            const dto = plainToInstance(UserLocationDto, {
                userId: users[4].id,
                locationId: locationA.id,
                roleIds: [roles[0].id],
            });
            await dataSource.transaction(async (manager) => {
                assignment = await service.createEntityForTest(dto, manager);
            });
            expect(assignment.id).toBeDefined();
            expect(assignment.locationId).toBe(locationA.id);
        });

        it('should update assignment roles', async () => {
            const dto = plainToInstance(UserLocationDto, {
                userId: users[4].id,
                locationId: locationA.id,
                roleIds: [roles[1].id],
            });
            const loaded = await userLocationRepo.findOneOrFail({
                where: { id: assignment.id },
                relations: ['user', 'roles'],
            });
            await dataSource.transaction(async (manager) => {
                await service.updateEntityForTest(dto, loaded, manager);
                await manager.save(loaded);
            });
            const reloaded = await userLocationRepo.findOneOrFail({
                where: { id: assignment.id },
                relations: ['roles'],
            });
            expect(reloaded.roles.map((r) => r.id)).toEqual([roles[1].id]);
        });

        it('should remove assignment', async () => {
            await service.remove(assignment.id);
            await expect(service.findOne(assignment.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    describe('versioning', () => {
        let assignment: UserLocation;

        const load = () =>
            userLocationRepo.findOneOrFail({
                where: { id: assignment.id },
                relations: ['user', 'roles'],
            });

        it('create returns version 1', async () => {
            assignment = await service.create(
                plainToInstance(UserLocationDto, {
                    userId: users[4].id,
                    locationId: locationA.id,
                    roleIds: [roles[0].id],
                    version: 7,
                }),
            );
            expect(assignment.version).toBe(1);
        });

        it('an update with the current version returns the next version', async () => {
            const updated = await service.update(
                assignment.id,
                userLocationToDto(await load(), {
                    roleIds: [roles[0].id, roles[1].id],
                }),
            );
            expect(updated.version).toBe(2);
            const reloaded = await load();
            expect(reloaded.version).toBe(2);
            expect(reloaded.roles.map((r) => r.id).sort()).toEqual(
                [roles[0].id, roles[1].id].sort(),
            );
        });

        it('an update with a stale version throws VERSION_CONFLICT and leaves the row untouched', async () => {
            await expect(
                service.update(
                    assignment.id,
                    userLocationToDto(await load(), {
                        roleIds: [],
                        version: 1,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const reloaded = await load();
            expect(reloaded.version).toBe(2);
            expect(reloaded.roles).toHaveLength(2);
        });

        it('a changed locationId is IMMUTABLE_FIELD', async () => {
            try {
                await service.update(
                    assignment.id,
                    userLocationToDto(await load(), {
                        locationId: locationB.id,
                    }),
                );
                throw new Error('expected ValidationException');
            } catch (e) {
                expect(e).toBeInstanceOf(ValidationException);
                expectValidationErrorPayload(
                    (e as ValidationException).errors,
                    [],
                    createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                        'locationId',
                    ]),
                );
            }
            expect((await load()).locationId).toBe(locationA.id);
        });

        it('should delete', async () => {
            await service.remove(assignment.id);
            await expect(service.findOne(assignment.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded assignment in findAll results', async () => {
        const result = await service.findAll({ limit: 100 });
        const found = result.items.find((a) => a.id === assignments[0].id);
        expect(found).toBeDefined();
    });

    it('should find one assignment with relations', async () => {
        const result = await service.findOne(assignments[0].id, [
            'user',
            'roles',
        ]);
        expect(result.id).toBe(assignments[0].id);
        expect(result.user.id).toBe(users[0].id);
        expect(Array.isArray(result.roles)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    it("findAll filtered by user returns only that user's assignments", async () => {
        const result = await service.findAll({
            limit: 100,
            filters: [`user=${users[0].id}`],
        });
        expect(result.items.every((a) => a.id === assignments[0].id)).toBe(
            true,
        );
        expect(
            result.items.find((a) => a.id === assignments[0].id),
        ).toBeDefined();
    });

    describe('a user can hold different roles at different locations', () => {
        it('reflects distinct role sets per location for the same user', async () => {
            requestContext.setContext({
                isOwner: true,
                locations: [],
            });

            const atLocationA = await userLocationRepo.save({
                locationId: locationA.id,
                user: users[0],
                roles: [roles[0]],
            } as UserLocation);
            const atLocationB = await userLocationRepo.save({
                locationId: locationB.id,
                user: users[0],
                roles: [roles[1]],
            } as UserLocation);

            const result = await service.findAll({
                limit: 100,
                filters: [`user=${users[0].id}`],
            });

            const foundA = result.items.find((a) => a.id === atLocationA.id);
            const foundB = result.items.find((a) => a.id === atLocationB.id);
            expect(foundA?.locationId).toBe(locationA.id);
            expect(foundB?.locationId).toBe(locationB.id);

            const reloadedA = await userLocationRepo.findOneOrFail({
                where: { id: atLocationA.id },
                relations: ['roles'],
            });
            const reloadedB = await userLocationRepo.findOneOrFail({
                where: { id: atLocationB.id },
                relations: ['roles'],
            });
            expect(reloadedA.roles.map((r) => r.id)).toEqual([roles[0].id]);
            expect(reloadedB.roles.map((r) => r.id)).toEqual([roles[1].id]);

            await userLocationRepo.delete([atLocationA.id, atLocationB.id]);
        });
    });

    describe('global users and roles', () => {
        it('assigns the same user and role at a location in another business', async () => {
            requestContext.setContext({ isOwner: true, locations: [] });

            const here = await service.create(
                plainToInstance(UserLocationDto, {
                    userId: users[4].id,
                    locationId: locationA.id,
                    roleIds: [roles[0].id],
                }),
            );
            const there = await service.create(
                plainToInstance(UserLocationDto, {
                    userId: users[4].id,
                    locationId: otherBusinessLocation.id,
                    roleIds: [roles[0].id],
                }),
            );
            testCtx.addCleanupFunction(async () => {
                await userLocationRepo.delete([here.id, there.id]);
            });

            const rows = await userLocationRepo.find({
                where: { user: { id: users[4].id } },
                relations: ['roles'],
            });
            expect(rows.map((a) => a.locationId).sort()).toEqual(
                [locationA.id, otherBusinessLocation.id].sort(),
            );
            expect(rows.every((a) => a.roles[0].id === roles[0].id)).toBe(true);
        });
    });

    describe('location scoping', () => {
        it('findOne throws NotFoundException for an id at a location the caller is not assigned to', async () => {
            await expect(
                service.findOne(otherLocationAssignment.id),
            ).rejects.toThrow(NotFoundException);
        });

        it('isOwner bypasses location authorization', async () => {
            requestContext.setContext({
                isOwner: true,
                locations: [],
            });

            const result = await service.findOne(otherLocationAssignment.id);
            expect(result.id).toBe(otherLocationAssignment.id);
        });
    });
});
