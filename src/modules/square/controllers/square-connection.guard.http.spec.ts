import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SquareClientFactory } from '../client/square-client.factory';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareOAuthState } from '../entities/square-oauth-state.entity';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';
import { getSquareTestingModule } from '../utils/square-testing.module';
import { SquareTestUtil } from '../utils/square-test.util';

const P = `t${Date.now()}`;

describe('square connection controller (access)', () => {
    let app: INestApplication;
    let fake: FakeSquareClientFactory;
    let connectionRepo: Repository<SquareConnection>;
    let stateRepo: Repository<SquareOAuthState>;
    let tenantRepo: Repository<Tenant>;
    let businessRepo: Repository<Business>;
    let squareTestUtil: SquareTestUtil;

    let tenant: Tenant;
    let business: Business;
    let location: Location;
    let connection: SquareConnection;
    let currentUser: TestUser | undefined;

    const owner = (): TestUser => ({
        tenantId: tenant.id,
        isOwner: true,
        locations: [],
    });

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        fake = module.get(SquareClientFactory);
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        stateRepo = module.get(getRepositoryToken(SquareOAuthState));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        businessRepo = tenantRepo.manager.getRepository(Business);

        ({
            tenant,
            business,
            locations: [location],
        } = await module.get(LocationTestUtil).seedLocations(P, undefined, 1));
        squareTestUtil = module.get(SquareTestUtil);
        connection = await squareTestUtil.seedConnection(P, business);

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await stateRepo.delete({ businessId: business.id });
        await connectionRepo.delete(connection.id);
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => {
        fake.reset();
        fake.appApi.oAuth.revokeToken =
            (): Promise<Square.RevokeTokenResponse> =>
                Promise.resolve({ success: true });
        currentUser = owner();
    });

    // Every owner route
    const ownerRoutes = [
        [
            'GET /square/connections',
            () => request(app.getHttpServer()).get('/square/connections'),
        ],
        [
            'POST /square/connections/authorize',
            () =>
                request(app.getHttpServer())
                    .post('/square/connections/authorize')
                    .send({ businessId: business.id }),
        ],
        [
            'DELETE /square/connections/:id',
            () =>
                request(app.getHttpServer()).delete(
                    `/square/connections/${connection.id}`,
                ),
        ],
        [
            'PATCH /square/connections/:id/default-category',
            () =>
                request(app.getHttpServer())
                    .patch(
                        `/square/connections/${connection.id}/default-category`,
                    )
                    .send({ orderCategoryId: null }),
        ],
    ] as const;

    describe.each(ownerRoutes)('%s', (_route, send) => {
        it.each(['admin', 'manager'])(
            'rejects a location %s who is not an owner with 403',
            async (role) => {
                currentUser = {
                    tenantId: tenant.id,
                    isOwner: false,
                    locations: [{ locationId: location.id, roles: [role] }],
                };
                const res = await send();
                expect(res.status).toBe(403);
            },
        );

        it('rejects an unauthenticated request with 401', async () => {
            currentUser = undefined;
            const res = await send();
            expect(res.status).toBe(401);
        });

        it('lets the owner through', async () => {
            const res = await send();
            expect(res.status).toBe(200);
        });
    });

    describe('POST /square/connections/:id/remove', () => {
        let removable: SquareConnection;
        let removableBusiness: Business;

        beforeEach(async () => {
            removableBusiness = await seedBusiness(
                businessRepo,
                P,
                `removable-${Date.now()}`,
            );
            removable = await squareTestUtil.seedConnection(
                P,
                removableBusiness,
                { status: 'disconnected' },
            );
        });

        afterEach(async () => {
            await connectionRepo.delete(removable.id);
            await businessRepo.delete(removableBusiness.id);
        });

        const remove = (id = removable.id) =>
            request(app.getHttpServer()).post(
                `/square/connections/${id}/remove`,
            );

        it.each(['admin', 'manager'])(
            'rejects a location %s who is not an owner with 403, removing nothing',
            async (role) => {
                currentUser = {
                    isOwner: false,
                    locations: [{ locationId: location.id, roles: [role] }],
                };
                expect((await remove()).status).toBe(403);
                expect(
                    await connectionRepo.existsBy({ id: removable.id }),
                ).toBe(true);
            },
        );

        it('rejects an unauthenticated request with 401', async () => {
            currentUser = undefined;
            expect((await remove()).status).toBe(401);
        });

        it('lets the owner remove a disconnected connection', async () => {
            expect((await remove()).status).toBe(204);
            expect(await connectionRepo.existsBy({ id: removable.id })).toBe(
                false,
            );
        });

        it('returns 409 for a connection that is still connected', async () => {
            await connectionRepo.update(removable.id, { status: 'connected' });
            const res = await remove();
            expect(res.status).toBe(409);
            expect(res.body).toMatchObject({
                code: 'SQUARE_CONNECTION_NOT_DISCONNECTED',
            });
        });

        it('404s an unknown connection id', async () => {
            expect((await remove(9_999_999)).status).toBe(404);
        });
    });

    it('lists the connection with its business and no token fields', async () => {
        const res = await request(app.getHttpServer()).get(
            '/square/connections',
        );
        expect(res.status).toBe(200);
        expect(res.body).toContainEqual({
            id: connection.id,
            businessId: business.id,
            businessName: business.name,
            merchantName: `${P}-business`,
            status: expect.any(String) as unknown,
            defaultOrderCategoryId: null,
        });
        expect(res.text).not.toMatch(/token/i);
    });

    it('404s an unknown connection id', async () => {
        const disconnect = await request(app.getHttpServer()).delete(
            '/square/connections/9999999',
        );
        expect(disconnect.status).toBe(404);
        const category = await request(app.getHttpServer())
            .patch('/square/connections/9999999/default-category')
            .send({ orderCategoryId: null });
        expect(category.status).toBe(404);
    });

    it('rejects authorize for a business that does not exist', async () => {
        const res = await request(app.getHttpServer())
            .post('/square/connections/authorize')
            .send({ businessId: 9_999_999 });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('rejects authorize without a business id as an invalid request', async () => {
        const res = await request(app.getHttpServer())
            .post('/square/connections/authorize')
            .send({});
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: 'INVALID_REQUEST' });
    });

    it('lets the OAuth callback through without a user', async () => {
        currentUser = undefined;
        const res = await request(app.getHttpServer()).get(
            '/square/oauth/callback',
        );
        expect(res.status).toBe(302);
    });
});
