import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { LocationDto } from '../dto/location.dto';
import { Location } from '../entities/location.entity';
import { locationToDto } from '../utils/entity-transformers/location.dto.transformer';
import { LocationTestUtil } from '../utils/location-test.util';
import { getLocationsTestingModule } from '../utils/locations-testing.module';
import { LocationService } from './location.service';

class TestableLocationService extends LocationService {
    async createEntityForTest(
        dto: LocationDto,
        manager: EntityManager,
    ): Promise<Location> {
        return this.createEntity(dto, manager);
    }
}

const P = `t${Date.now()}`;

describe('Location Service', () => {
    let locationTestUtil: LocationTestUtil;
    let locationService: TestableLocationService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let locationRepo: Repository<Location>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let locations: Location[];
    let otherBusinessLocations: Location[];

    beforeAll(async () => {
        const module: TestingModule = await getLocationsTestingModule({
            locationServiceClass: TestableLocationService,
        });
        locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);
        locationService = module.get<TestableLocationService>(LocationService);
        dataSource = module.get(DataSource);
        locationRepo = module.get(getRepositoryToken(Location));
        businessRepo = module.get(getRepositoryToken(Business));

        ({ business, locations } = await locationTestUtil.seedLocations(P));
        ({ business: otherBusiness, locations: otherBusinessLocations } =
            await locationTestUtil.seedLocations(`${P}-other`, 1));
    });

    afterAll(async () => {
        await locationRepo.delete(
            [...locations, ...otherBusinessLocations].map((l) => l.id),
        );
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('location lifecycle (versioned full PUT)', () => {
        let location: Location;

        it('creates the location at version 1', async () => {
            location = await locationService.create(
                plainToInstance(LocationDto, {
                    name: `${P}-location-create`,
                    businessId: business.id,
                    address: '1 Main St',
                    phoneNumber: null,
                    email: null,
                }),
            );
            expect(location.id).toBeDefined();
            expect(location.name).toEqual(`${P}-location-create`);
            expect(location.businessId).toEqual(business.id);
            expect(location.address).toEqual('1 Main St');
            expect(location.version).toBe(1);
        });

        it('updates with the current version and returns the next one', async () => {
            const updated = await locationService.update(
                location.id,
                locationToDto(location, {
                    name: `${P}-location-updated`,
                    address: null,
                    email: 'loc@example.com',
                }),
            );
            expect(updated.version).toBe(2);
            const result = await locationRepo.findOneOrFail({
                where: { id: location.id },
            });
            expect(result.name).toEqual(`${P}-location-updated`);
            expect(result.address).toBeNull();
            expect(result.email).toEqual('loc@example.com');
            expect(result.version).toBe(2);
            location = result;
        });

        it('a stale version is VERSION_CONFLICT and leaves the location untouched', async () => {
            await expect(
                locationService.update(
                    location.id,
                    locationToDto(location, {
                        name: `${P}-stale`,
                        version: 1,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await locationRepo.findOneOrFail({
                where: { id: location.id },
            });
            expect(after.name).toEqual(`${P}-location-updated`);
            expect(after.version).toBe(2);
        });

        it('should remove location', async () => {
            const deleteResult = await locationService.remove(location.id);
            expect(deleteResult).toBe(true);
            await expect(locationService.findOne(location.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('refuses at the database to delete a business that has locations', async () => {
        await expect(businessRepo.delete(business.id)).rejects.toThrow(
            /foreign key/i,
        );
        expect(
            await businessRepo.findOneBy({ id: business.id }),
        ).not.toBeNull();
    });

    it('should find seeded location in findAll results', async () => {
        const result = await locationService.findAll({
            businessId: business.id,
        });
        const found = result.items.find((l) => l.id === locations[0].id);
        expect(found).toBeDefined();
    });

    it('should find one location with relations', async () => {
        const result = await locationService.findOne(locations[0].id, [
            'business',
        ]);
        expect(result.id).toEqual(locations[0].id);
        expect(result.business?.id).toEqual(business.id);
    });

    describe('locations are global', () => {
        it("findAll lists every business's locations", async () => {
            const result = await locationService.findAll({ limit: 1000 });
            const ids = result.items.map((l) => l.id);
            expect(ids).toEqual(
                expect.arrayContaining(
                    [...locations, ...otherBusinessLocations].map((l) => l.id),
                ),
            );
        });

        it('findAll with a business filter lists only that business', async () => {
            const result = await locationService.findAll({
                limit: 1000,
                businessId: business.id,
            });
            const ids = result.items.map((l) => l.id);
            expect(ids).toEqual(
                expect.arrayContaining(locations.map((l) => l.id)),
            );
            expect(ids).not.toContain(otherBusinessLocations[0].id);
        });

        it("findOne finds another business's location", async () => {
            const result = await locationService.findOne(
                otherBusinessLocations[0].id,
            );
            expect(result.businessId).toBe(otherBusiness.id);
        });

        it('createEntity saves the business from the DTO', async () => {
            const dto = plainToInstance(LocationDto, {
                name: `${P}-location-created`,
                businessId: business.id,
                address: null,
                phoneNumber: null,
                email: null,
            });
            let created!: Location;
            await dataSource.transaction(async (manager) => {
                created = await locationService.createEntityForTest(
                    dto,
                    manager,
                );
            });
            testCtx.addCleanupFunction(async () => {
                await locationRepo.delete(created.id);
            });
            expect(created.businessId).toBe(business.id);
        });
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(locationService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    it('rejects a changed businessId on update as IMMUTABLE_FIELD', async () => {
        const location = await locationService.findOne(locations[1].id);
        await expect(
            locationService.update(
                location.id,
                locationToDto(location, { businessId: otherBusiness.id }),
            ),
        ).rejects.toThrow(ValidationException);
        const row = await locationRepo.findOneOrFail({
            where: { id: location.id },
        });
        expect(row.businessId).toBe(business.id);
        expect(row.version).toBe(location.version);
    });
});
