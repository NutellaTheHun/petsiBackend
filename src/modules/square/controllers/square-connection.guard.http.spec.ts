import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';
import { SquareClientFactory } from '../client/square-client.factory';
import { SquareConnection } from '../entities/square-connection.entity';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';
import { getSquareTestingModule } from '../utils/square-testing.module';
import { SquareTestUtil } from '../utils/square-test.util';

const P = `t${Date.now()}`;

/** Roles are still carried per location until roles move onto the user. */
const withRole = (role: string): TestUser => ({
    isOwner: false,
    locations: [{ locationId: 1, roles: [role] }],
});

describe('square connection controller (access)', () => {
    let app: INestApplication;
    let fake: FakeSquareClientFactory;
    let connectionRepo: Repository<SquareConnection>;
    let squareTestUtil: SquareTestUtil;

    let connection: SquareConnection;
    let currentUser: TestUser | undefined;

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        fake = module.get(SquareClientFactory);
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        squareTestUtil = module.get(SquareTestUtil);
        // Disconnected, so authorize may start a reconnect and DELETE is a
        // no-op that never calls Square
        connection = await squareTestUtil.seedConnection(P, {
            status: 'disconnected',
        });

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await connectionRepo.delete(connection.id);
        await app.close();
    });

    beforeEach(() => {
        fake.reset();
        fake.appApi.oAuth.revokeToken =
            (): Promise<Square.RevokeTokenResponse> =>
                Promise.resolve({ success: true });
        currentUser = withRole(ROLE_ADMIN);
    });

    // Every admin route
    const adminRoutes = [
        [
            'GET /square/connections',
            () => request(app.getHttpServer()).get('/square/connections'),
        ],
        [
            'POST /square/connections/authorize',
            () =>
                request(app.getHttpServer()).post(
                    '/square/connections/authorize',
                ),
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

    describe.each(adminRoutes)('%s', (_route, send) => {
        it.each([ROLE_MANAGER, ROLE_STAFF])(
            'rejects a %s with 403',
            async (role) => {
                currentUser = withRole(role);
                const res = await send();
                expect(res.status).toBe(403);
            },
        );

        it('rejects an unauthenticated request with 401', async () => {
            currentUser = undefined;
            const res = await send();
            expect(res.status).toBe(401);
        });

        it('lets an admin through', async () => {
            const res = await send();
            expect(res.status).toBe(200);
        });
    });

    describe('POST /square/connections/:id/remove', () => {
        let removable: SquareConnection;

        beforeEach(async () => {
            removable = await squareTestUtil.seedConnection(P, {
                status: 'disconnected',
            });
        });

        afterEach(async () => {
            await connectionRepo.delete(removable.id);
        });

        const remove = (id = removable.id) =>
            request(app.getHttpServer()).post(
                `/square/connections/${id}/remove`,
            );

        it('rejects a manager with 403, removing nothing', async () => {
            currentUser = withRole(ROLE_MANAGER);
            expect((await remove()).status).toBe(403);
            expect(await connectionRepo.existsBy({ id: removable.id })).toBe(
                true,
            );
        });

        it('rejects an unauthenticated request with 401', async () => {
            currentUser = undefined;
            expect((await remove()).status).toBe(401);
        });

        it('lets an admin remove a disconnected connection', async () => {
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

    it('lists the connection with no token fields', async () => {
        const res = await request(app.getHttpServer()).get(
            '/square/connections',
        );
        expect(res.status).toBe(200);
        expect(res.body).toContainEqual({
            id: connection.id,
            merchantName: `${P}-business`,
            status: 'disconnected',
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

    it('lets the OAuth callback through without a user', async () => {
        currentUser = undefined;
        const res = await request(app.getHttpServer()).get(
            '/square/oauth/callback',
        );
        expect(res.status).toBe(302);
    });
});
