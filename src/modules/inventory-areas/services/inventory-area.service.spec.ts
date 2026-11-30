import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { InventoryAreaDto } from '../dto/inventory-area/inventory-area.dto';
import { InventoryArea } from '../entities/inventory-area.entity';
import { inventoryAreaToDto } from '../utils/entity-transformers/inventory-area.dto.transformer';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaService } from './inventory-area.service';

const P = `t${Date.now()}`;

describe('Inventory area service', () => {
    let testingUtil: InventoryAreaTestUtil;
    let locationTestUtil: LocationTestUtil;
    let service: InventoryAreaService;
    let testCtx: DatabaseTestContext;
    let areaRepo: Repository<InventoryArea>;
    let requestContext: TestRequestContextService;
    let locationA: Location;
    let locationB: Location;

    let areas: InventoryArea[];
    let otherLocationArea: InventoryArea;

    const setNormalContext = () =>
        requestContext.setContext({
            isOwner: false,
            locations: [{ locationId: locationA.id, roles: ['staff'] }],
        });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);
        locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);
        service = module.get<InventoryAreaService>(InventoryAreaService);
        areaRepo = module.get(getRepositoryToken(InventoryArea));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        ({
            locations: [locationA, locationB],
        } = await locationTestUtil.seedLocations(P, 2));

        setNormalContext();

        ({ areas } = await testingUtil.seedAreas(P, locationA.id));
        otherLocationArea = await areaRepo.save({
            name: `${P}-other-location-area`,
            locationId: locationB.id,
        } as InventoryArea);
    });

    afterAll(async () => {
        await areaRepo.delete([
            ...areas.map((a) => a.id),
            otherLocationArea.id,
        ]);
        await locationTestUtil.deleteLocations(P, [locationA, locationB]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        setNormalContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('area lifecycle (versioned full PUT)', () => {
        let area: InventoryArea;

        it('creates the area at version 1', async () => {
            area = await service.create(
                plainToInstance(InventoryAreaDto, {
                    name: `${P}-lifecycle-area`,
                    locationId: locationA.id,
                }),
            );
            expect(area.id).toBeDefined();
            expect(area.name).toBe(`${P}-lifecycle-area`);
            expect(area.locationId).toBe(locationA.id);
            expect(area.version).toBe(1);
        });

        it('updates with the current version and returns the next one', async () => {
            const updated = await service.update(
                area.id,
                inventoryAreaToDto(area, {
                    name: `${P}-lifecycle-area-updated`,
                }),
            );
            expect(updated.version).toBe(2);
            const reloaded = await areaRepo.findOneOrFail({
                where: { id: area.id },
            });
            expect(reloaded.name).toBe(`${P}-lifecycle-area-updated`);
            expect(reloaded.version).toBe(2);
            area = reloaded;
        });

        it('an echo update bumps the version', async () => {
            const updated = await service.update(
                area.id,
                inventoryAreaToDto(area),
            );
            expect(updated.version).toBe(3);
            area = await areaRepo.findOneOrFail({ where: { id: area.id } });
        });

        it('a stale version is VERSION_CONFLICT and leaves the area untouched', async () => {
            await expect(
                service.update(
                    area.id,
                    inventoryAreaToDto(area, {
                        name: `${P}-stale-rename`,
                        version: 2,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await areaRepo.findOneOrFail({
                where: { id: area.id },
            });
            expect(after.name).toBe(`${P}-lifecycle-area-updated`);
            expect(after.version).toBe(3);
        });

        it('should remove area', async () => {
            await service.remove(area.id);
            await expect(service.findOne(area.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded area in findAll results', async () => {
        const result = await service.findAll({ limit: 100 });
        const found = result.items.find((a) => a.id === areas[0].id);
        expect(found).toBeDefined();
    });

    it('should find one area with relations', async () => {
        const result = await service.findOne(areas[0].id, ['inventoryCounts']);
        expect(result.id).toBe(areas[0].id);
        expect(Array.isArray(result.inventoryCounts)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('location scoping', () => {
        it('create stamps the DTO location', async () => {
            const created = await service.create(
                plainToInstance(InventoryAreaDto, {
                    name: `${P}-location-stamped`,
                    locationId: locationA.id,
                }),
            );
            expect(created.locationId).toBe(locationA.id);
            await areaRepo.delete(created.id);
        });

        it('findOne throws NotFoundException for an id at a location the caller is not assigned to', async () => {
            await expect(service.findOne(otherLocationArea.id)).rejects.toThrow(
                NotFoundException,
            );
        });

        it('findAll excludes areas at locations the caller is not assigned to', async () => {
            const result = await service.findAll({ limit: 100 });
            expect(
                result.items.find((a) => a.id === otherLocationArea.id),
            ).toBeUndefined();
        });

        it('findAll with an unauthorized locationId filter throws ForbiddenException', async () => {
            await expect(
                service.findAll({ limit: 100, locationId: locationB.id }),
            ).rejects.toThrow(ForbiddenException);
        });

        it("findAll with an authorized locationId filter returns only that location's areas", async () => {
            const result = await service.findAll({
                limit: 100,
                locationId: locationA.id,
            });
            expect(
                result.items.find((a) => a.id === areas[0].id),
            ).toBeDefined();
            expect(
                result.items.every((a) => a.locationId === locationA.id),
            ).toBe(true);
        });

        it('remove throws NotFoundException for an id at an unauthorized location', async () => {
            await expect(service.remove(otherLocationArea.id)).rejects.toThrow(
                NotFoundException,
            );
        });

        it('isOwner bypasses location authorization', async () => {
            requestContext.setContext({
                isOwner: true,
                locations: [],
            });

            const result = await service.findOne(otherLocationArea.id);
            expect(result.id).toBe(otherLocationArea.id);

            const findAllResult = await service.findAll({ limit: 100 });
            expect(
                findAllResult.items.find((a) => a.id === otherLocationArea.id),
            ).toBeDefined();
        });
    });
});
