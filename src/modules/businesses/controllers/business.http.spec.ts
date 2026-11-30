import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { ErrorResponseDto } from '../../../common/exceptions/error-response.dto';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { Business } from '../entities/business.entity';
import { seedBusiness } from '../utils/business-test.util';
import { getBusinessesTestingModule } from '../utils/businesses-testing.module';

const P = `t${Date.now()}`;

describe('business controller (HTTP)', () => {
    let app: INestApplication;
    let repo: Repository<Business>;

    let business: Business;
    const createdIds: number[] = [];
    let currentUser: TestUser | undefined;

    const owner = (): TestUser => ({
        isOwner: true,
        locations: [],
    });
    // An admin at a location is still not the owner.
    const locationAdmin = (): TestUser => ({
        isOwner: false,
        locations: [{ locationId: 1, roles: [ROLE_ADMIN] }],
    });
    // No roles anywhere: authenticated only.
    const plainUser = (): TestUser => ({
        isOwner: false,
        locations: [],
    });

    beforeAll(async () => {
        const module: TestingModule = await getBusinessesTestingModule();
        repo = module.get(getRepositoryToken(Business));
        business = await seedBusiness(repo, P);

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await repo.delete([business.id, ...createdIds]);
        await app.close();
    });

    beforeEach(() => {
        currentUser = undefined;
    });

    describe('POST /businesses', () => {
        it('rejects a location admin who is not the owner with 403', async () => {
            currentUser = locationAdmin();
            await request(app.getHttpServer())
                .post('/businesses')
                .send({ name: `${P}-by-admin` })
                .expect(403);
            expect(
                await repo.findOne({ where: { name: `${P}-by-admin` } }),
            ).toBeNull();
        });

        it('rejects an unauthenticated request with 401', async () => {
            await request(app.getHttpServer())
                .post('/businesses')
                .send({ name: `${P}-anon` })
                .expect(401);
        });

        it('creates a business for the owner', async () => {
            currentUser = owner();
            const res = await request(app.getHttpServer())
                .post('/businesses')
                .send({ name: `${P}-by-owner` })
                .expect(201);
            expect(res.body).toMatchObject({ name: `${P}-by-owner` });
            expect((res.body as Business).id).toEqual(expect.any(Number));
            createdIds.push((res.body as Business).id);
        });

        it('returns a 400 VALIDATION_ERROR for a duplicate name', async () => {
            currentUser = owner();
            const res = await request(app.getHttpServer())
                .post('/businesses')
                .send({ name: business.name })
                .expect(400);
            expect((res.body as ErrorResponseDto).code).toBe(
                'VALIDATION_ERROR',
            );
        });
    });

    describe('PUT /businesses/:id', () => {
        it('rejects a location admin who is not the owner with 403', async () => {
            currentUser = locationAdmin();
            await request(app.getHttpServer())
                .put(`/businesses/${business.id}`)
                .send({
                    name: `${P}-renamed-by-admin`,
                    version: business.version,
                })
                .expect(403);
            const row = await repo.findOneByOrFail({ id: business.id });
            expect(row.name).toBe(business.name);
        });

        it('renames the business for the owner', async () => {
            currentUser = owner();
            const res = await request(app.getHttpServer())
                .put(`/businesses/${business.id}`)
                .send({ name: `${P}-renamed`, version: business.version })
                .expect(200);
            expect((res.body as Business).name).toBe(`${P}-renamed`);
            expect((res.body as Business).version).toBe(business.version + 1);
            business = await repo.findOneByOrFail({ id: business.id });
            expect(business.name).toBe(`${P}-renamed`);
        });
    });

    describe('reads', () => {
        it('lists businesses for any authenticated user', async () => {
            currentUser = plainUser();
            const res = await request(app.getHttpServer())
                .get('/businesses')
                .query({ limit: 1000 })
                .expect(200);
            const ids = (res.body as PaginatedResult<Business>).items.map(
                (b) => b.id,
            );
            expect(ids).toContain(business.id);
        });

        it('gets one business for any authenticated user', async () => {
            currentUser = plainUser();
            const res = await request(app.getHttpServer())
                .get(`/businesses/${business.id}`)
                .expect(200);
            expect((res.body as Business).id).toBe(business.id);
        });

        it('rejects an unauthenticated list with 401', async () => {
            await request(app.getHttpServer()).get('/businesses').expect(401);
        });

        // Business has no businessId column, so the generic business list
        // filter (ServiceBase.applyScope) refuses it rather than ignoring it.
        it('returns 400 INVALID_REQUEST for a business filter on an entity with no business column', async () => {
            currentUser = plainUser();
            const res = await request(app.getHttpServer())
                .get('/businesses')
                .query({ businessId: business.id })
                .expect(400);
            const body = res.body as ErrorResponseDto;
            expect(body.code).toBe('INVALID_REQUEST');
            expect(body.details).toEqual({ fields: ['businessId'] });
        });
    });

    it('has no delete route, even for the owner', async () => {
        currentUser = owner();
        await request(app.getHttpServer())
            .delete(`/businesses/${business.id}`)
            .expect(404);
        expect(await repo.findOneBy({ id: business.id })).not.toBeNull();
    });
});
