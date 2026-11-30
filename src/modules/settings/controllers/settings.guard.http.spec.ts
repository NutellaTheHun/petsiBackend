import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { EffectiveSettingDto } from '../dto/effective-setting.dto';
import { Setting, SettingValueType } from '../entities/setting.entity';
import { settingToDto } from '../utils/entity-transformers/setting.dto.transformer';
import { SettingTestUtil } from '../utils/setting-test.util';
import { getSettingsTestingModule } from '../utils/settings-testing.module';

const P = `t${Date.now()}`;

describe('settings controller (owner guard and location scope)', () => {
    let app: INestApplication;
    let settingRepo: Repository<Setting>;
    let businessRepo: Repository<Business>;
    let testingUtil: SettingTestUtil;
    let testCtx: DatabaseTestContext;
    let business: Business;
    let locationA: Location;
    let locationB: Location;
    let currentUser: TestUser;

    /** The top per-location role, which still isn't the owner. */
    const adminAtLocationA = (): TestUser => ({
        isOwner: false,
        locations: [{ locationId: locationA.id, roles: ['admin'] }],
    });

    const owner = (): TestUser => ({ isOwner: true, locations: [] });

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule();
        settingRepo = module.get(getRepositoryToken(Setting));
        businessRepo = module.get(getRepositoryToken(Business));
        testingUtil = module.get(SettingTestUtil);

        business = await seedBusiness(businessRepo, P);
        ({
            locations: [locationA, locationB],
        } = await module.get(LocationTestUtil).seedLocations(P, 2, business));

        // app.init() runs SettingsService.onApplicationBootstrap, which
        // inserts any missing global defaults.
        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await settingRepo.delete({ businessId: business.id });
        await businessRepo.manager
            .getRepository(Location)
            .delete([locationA.id, locationB.id]);
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        currentUser = adminAtLocationA();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    const seedOverride = async () => {
        const row = await testingUtil.seedSetting(
            business.id,
            'orderNumberPrefix',
            SettingValueType.String,
            'A-',
        );
        testCtx.addCleanupFunction(async () => {
            await settingRepo.delete(row.id);
        });
        return row;
    };

    async function postSetting(body: Record<string, unknown>) {
        const res = await request(app.getHttpServer())
            .post('/settings')
            .send(body);
        if (res.status === 201) {
            testCtx.addCleanupFunction(async () => {
                await settingRepo.delete((res.body as Setting).id);
            });
        }
        return res;
    }

    describe('POST /settings', () => {
        it('rejects a per-location admin with 403', async () => {
            const res = await postSetting({
                businessId: business.id,
                name: 'orderNumberPrefix',
                value: 'A-',
            });
            expect(res.status).toBe(403);
            expect(
                await settingRepo.count({
                    where: { businessId: business.id },
                }),
            ).toBe(0);
        });

        it('lets the owner write a business override', async () => {
            currentUser = owner();
            const res = await postSetting({
                businessId: business.id,
                name: 'orderNumberPrefix',
                value: 'A-',
            });
            expect(res.status).toBe(201);
            expect((res.body as Setting).businessId).toBe(business.id);
        });
    });

    describe('PUT /settings/:id', () => {
        it('rejects a per-location admin with 403', async () => {
            const row = await seedOverride();
            const res = await request(app.getHttpServer())
                .put(`/settings/${row.id}`)
                .send(settingToDto(row, { value: 'B-' }));
            expect(res.status).toBe(403);
            const reloaded = await settingRepo.findOneByOrFail({ id: row.id });
            expect(reloaded.value).toBe('A-');
        });

        it('lets the owner update a value', async () => {
            currentUser = owner();
            const row = await seedOverride();
            const res = await request(app.getHttpServer())
                .put(`/settings/${row.id}`)
                .send(settingToDto(row, { value: 'B-' }));
            expect(res.status).toBe(200);
            expect((res.body as Setting).version).toBe(row.version + 1);
            const reloaded = await settingRepo.findOneByOrFail({ id: row.id });
            expect(reloaded.value).toBe('B-');
        });

        it('rejects changing businessId as IMMUTABLE_FIELD', async () => {
            currentUser = owner();
            const row = await seedOverride();
            const res = await request(app.getHttpServer())
                .put(`/settings/${row.id}`)
                .send(
                    settingToDto(row, {
                        value: 'B-',
                        businessId: business.id + 1,
                    }),
                );
            expect(res.status).toBe(400);
            expect(JSON.stringify(res.body)).toContain('IMMUTABLE_FIELD');
        });
    });

    describe('DELETE /settings/:id', () => {
        it('rejects a per-location admin with 403', async () => {
            const row = await seedOverride();
            const res = await request(app.getHttpServer()).delete(
                `/settings/${row.id}`,
            );
            expect(res.status).toBe(403);
            expect(await settingRepo.findOneBy({ id: row.id })).not.toBeNull();
        });

        it('lets the owner remove a business override', async () => {
            currentUser = owner();
            const row = await seedOverride();
            const res = await request(app.getHttpServer()).delete(
                `/settings/${row.id}`,
            );
            expect(res.status).toBe(204);
            expect(await settingRepo.findOneBy({ id: row.id })).toBeNull();
        });

        it('rejects removing a global default with 400', async () => {
            currentUser = owner();
            const row = await testingUtil.getGlobalDefault('taxRate');
            const res = await request(app.getHttpServer()).delete(
                `/settings/${row.id}`,
            );
            expect(res.status).toBe(400);
            expect(await settingRepo.findOneBy({ id: row.id })).not.toBeNull();
        });
    });

    describe('GET /settings/effective', () => {
        it("returns the caller's location with its business override applied", async () => {
            await seedOverride();
            const res = await request(app.getHttpServer())
                .get('/settings/effective')
                .query({ locationId: locationA.id });
            expect(res.status).toBe(200);
            const prefix = (res.body as EffectiveSettingDto[]).find(
                (r) => r.name === 'orderNumberPrefix',
            );
            expect(prefix?.value).toBe('A-');
            expect(prefix?.isOverridden).toBe(true);
        });

        it('rejects a location outside the caller scope with 403', async () => {
            const res = await request(app.getHttpServer())
                .get('/settings/effective')
                .query({ locationId: locationB.id });
            expect(res.status).toBe(403);
        });
    });
});
