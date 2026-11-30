import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestUser } from '../../../test/test-user-guard';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { ErrorResponseDto } from '../../../common/exceptions/error-response.dto';

const P = `t${Date.now()}`;

describe('inventory area controller (location scope enforcement)', () => {
    let app: INestApplication;
    let areaRepo: Repository<InventoryArea>;
    let testCtx: DatabaseTestContext;
    let locationTestUtil: LocationTestUtil;
    let locationA: Location;
    let locationB: Location;
    let currentUser: TestUser;

    const staffAtLocationA = (): TestUser => ({
        isOwner: false,
        locations: [{ locationId: locationA.id, roles: ['staff'] }],
    });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        areaRepo = module.get(getRepositoryToken(InventoryArea));

        locationTestUtil = module.get(LocationTestUtil);
        ({
            locations: [locationA, locationB],
        } = await locationTestUtil.seedLocations(P, 2));

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await locationTestUtil.deleteLocations(P, [locationA, locationB]);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        currentUser = staffAtLocationA();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function postArea(body: Record<string, unknown>) {
        const res = await request(app.getHttpServer())
            .post('/inventory-areas')
            .send(body);
        if (res.status === 201) {
            testCtx.addCleanupFunction(async () => {
                await areaRepo.delete((res.body as InventoryArea).id);
            });
        }
        return res;
    }

    describe('POST /inventory-areas', () => {
        it('lets a caller create an area at a location they are assigned to', async () => {
            const res = await postArea({
                name: `${P}-walk-in`,
                locationId: locationA.id,
            });
            expect(res.status).toBe(201);
            expect((res.body as InventoryArea).locationId).toBe(locationA.id);
        });

        it('rejects a location the caller is not assigned to with 403', async () => {
            const res = await postArea({
                name: `${P}-elsewhere`,
                locationId: locationB.id,
            });
            expect(res.status).toBe(403);
            expect(
                await areaRepo.count({ where: { name: `${P}-elsewhere` } }),
            ).toBe(0);
        });

        it('lets an owner create at any location', async () => {
            currentUser = {
                isOwner: true,
                locations: [],
            };
            const res = await postArea({
                name: `${P}-admin-area`,
                locationId: locationB.id,
            });
            expect(res.status).toBe(201);
        });
    });

    describe('PUT /inventory-areas/:id', () => {
        let area: InventoryArea;

        beforeEach(async () => {
            area = (
                await postArea({
                    name: `${P}-put-area`,
                    locationId: locationA.id,
                })
            ).body as InventoryArea;
        });

        it('updates the area when locationId is unchanged', async () => {
            const res = await request(app.getHttpServer())
                .put(`/inventory-areas/${area.id}`)
                .send({
                    name: `${P}-put-area-renamed`,
                    locationId: locationA.id,
                    version: area.version,
                });
            expect(res.status).toBe(200);
            expect((res.body as InventoryArea).name).toBe(
                `${P}-put-area-renamed`,
            );
        });

        it('rejects moving the area to another location with IMMUTABLE_FIELD', async () => {
            currentUser = {
                isOwner: true,
                locations: [],
            };
            const res = await request(app.getHttpServer())
                .put(`/inventory-areas/${area.id}`)
                .send({
                    name: area.name,
                    locationId: locationB.id,
                    version: area.version,
                });
            expect(res.status).toBe(400);
            expect((res.body as ErrorResponseDto).code).toBe(
                'VALIDATION_ERROR',
            );
            expect(
                JSON.stringify((res.body as ErrorResponseDto).details),
            ).toContain('IMMUTABLE_FIELD');
            const row = await areaRepo.findOneOrFail({
                where: { id: area.id },
            });
            expect(row.locationId).toBe(locationA.id);
        });
    });
});

describe('inventory area count controller (location scope enforcement)', () => {
    let app: INestApplication;
    let areaRepo: Repository<InventoryArea>;
    let countRepo: Repository<InventoryAreaCount>;
    let locationTestUtil: LocationTestUtil;
    let locationA: Location;
    let locationB: Location;
    let areaB: InventoryArea;

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        areaRepo = module.get(getRepositoryToken(InventoryArea));
        countRepo = module.get(getRepositoryToken(InventoryAreaCount));

        locationTestUtil = module.get(LocationTestUtil);
        ({
            locations: [locationA, locationB],
        } = await locationTestUtil.seedLocations(`${P}-count`, 2));
        areaB = await areaRepo.save({
            name: `${P}-count-area-b`,
            locationId: locationB.id,
        });

        ({ app } = await createHttpTestApp(module, {
            user: (): TestUser => ({
                isOwner: false,
                locations: [{ locationId: locationA.id, roles: ['staff'] }],
            }),
        }));
    });

    afterAll(async () => {
        await areaRepo.delete(areaB.id);
        await locationTestUtil.deleteLocations(`${P}-count`, [
            locationA,
            locationB,
        ]);
        await app.close();
    });

    it("POST rejects a count at a location the caller isn't assigned to with 403", async () => {
        const res = await request(app.getHttpServer())
            .post('/inventory-area-counts')
            .send({
                locationId: locationB.id,
                inventoryAreaId: areaB.id,
                countedInventoryItems: [],
            });
        expect(res.status).toBe(403);
        expect(
            await countRepo.count({
                where: { inventoryArea: { id: areaB.id } },
            }),
        ).toBe(0);
    });
});
