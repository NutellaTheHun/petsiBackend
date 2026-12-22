import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Setting } from '../entities/setting.entity';
import { settingToDto } from '../utils/entity-transformers/setting.dto.transformer';
import { SETTING_KEY_REGISTRY } from '../utils/setting-key.registry';
import { SettingTestUtil } from '../utils/setting-test.util';
import { getSettingsTestingModule } from '../utils/settings-testing.module';

const P = `t${Date.now()}`;

describe('settings controller (role gating and routes)', () => {
    let app: INestApplication;
    let settingRepo: Repository<Setting>;
    let testingUtil: SettingTestUtil;
    let currentUser: TestUser;
    let prefix: Setting;

    const withRole = (role: string): TestUser => ({
        isOwner: false,
        locations: [{ locationId: 1, roles: [role] }],
    });

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule();
        settingRepo = module.get(getRepositoryToken(Setting));
        testingUtil = module.get(SettingTestUtil);

        // app.init() runs SettingsService.onApplicationBootstrap, which
        // creates any missing registry row.
        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
        prefix = await testingUtil.getByName('orderNumberPrefix');
    });

    afterAll(async () => {
        await settingRepo.update(prefix.id, { value: prefix.value });
        await app.close();
    });

    beforeEach(() => {
        currentUser = withRole('staff');
    });

    describe('GET /settings', () => {
        it('succeeds for staff and lists every registered key', async () => {
            const res = await request(app.getHttpServer()).get('/settings');
            expect(res.status).toBe(200);
            const names = (res.body as PaginatedResult<Setting>).items.map(
                (s) => s.name,
            );
            expect(names).toEqual(
                expect.arrayContaining(Object.keys(SETTING_KEY_REGISTRY)),
            );
        });

        it('GET /settings/:id succeeds for staff', async () => {
            const res = await request(app.getHttpServer()).get(
                `/settings/${prefix.id}`,
            );
            expect(res.status).toBe(200);
            expect((res.body as Setting).name).toBe('orderNumberPrefix');
        });
    });

    describe('PUT /settings/:id', () => {
        it('is a 403 for a manager and leaves the value untouched', async () => {
            currentUser = withRole('manager');
            const row = await testingUtil.getByName('orderNumberPrefix');
            const res = await request(app.getHttpServer())
                .put(`/settings/${row.id}`)
                .send(settingToDto(row, { value: `${P}-M-` }));
            expect(res.status).toBe(403);
            const reloaded = await settingRepo.findOneByOrFail({ id: row.id });
            expect(reloaded.value).toBe(row.value);
        });

        it('succeeds for an admin', async () => {
            currentUser = withRole('admin');
            const row = await testingUtil.getByName('orderNumberPrefix');
            const res = await request(app.getHttpServer())
                .put(`/settings/${row.id}`)
                .send(settingToDto(row, { value: `${P}-A-` }));
            expect(res.status).toBe(200);
            expect((res.body as Setting).version).toBe(row.version + 1);
            const reloaded = await settingRepo.findOneByOrFail({ id: row.id });
            expect(reloaded.value).toBe(`${P}-A-`);
        });
    });

    describe('removed routes', () => {
        beforeEach(() => {
            currentUser = withRole('admin');
        });

        it('POST /settings is not routed', async () => {
            const res = await request(app.getHttpServer())
                .post('/settings')
                .send({ name: 'taxRate', value: 0.1 });
            expect(res.status).toBe(404);
        });

        it('DELETE /settings/:id is not routed', async () => {
            const res = await request(app.getHttpServer()).delete(
                `/settings/${prefix.id}`,
            );
            expect(res.status).toBe(404);
            expect(
                await settingRepo.findOneBy({ id: prefix.id }),
            ).not.toBeNull();
        });

        it('GET /settings/effective is not routed (it falls to GET :id, whose id pipe rejects it)', async () => {
            const res = await request(app.getHttpServer()).get(
                '/settings/effective',
            );
            expect(res.status).toBe(400);
        });
    });
});
