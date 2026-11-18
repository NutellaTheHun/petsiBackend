import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { ValidationErrorResponse } from '../../../common/validation/validation-error';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { OrderCategory } from '../../orders/entities/order-category.entity';
import { SquareClientFactory } from '../client/square-client.factory';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import { SquareOAuthState } from '../entities/square-oauth-state.entity';
import { SquareOAuthStateService } from '../services/square-oauth-state.service';
import { SquareTokenCryptoService } from '../services/square-token-crypto.service';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';
import {
    SQUARE_TEST_CONFIG,
    getSquareTestingModule,
} from '../utils/square-testing.module';
import { SquareTestUtil } from '../utils/square-test.util';
import { SQUARE_OAUTH_OUTCOMES } from '../services/square-oauth.service';

const P = `t${Date.now()}`;

describe('square OAuth connect flow (HTTP)', () => {
    let app: INestApplication;
    let fake: FakeSquareClientFactory;
    let connectionRepo: Repository<SquareConnection>;
    let linkRepo: Repository<SquareLocationLink>;
    let variationRepo: Repository<SquareVariationLink>;
    let stateRepo: Repository<SquareOAuthState>;
    let categoryRepo: Repository<OrderCategory>;
    let stateService: SquareOAuthStateService;
    let tokenCrypto: SquareTokenCryptoService;
    let squareTestUtil: SquareTestUtil;
    let testCtx: DatabaseTestContext;

    let otherBusiness: Business;
    let business: Business;
    let currentUser: TestUser | undefined;

    const merchantId = `${P}-merchant`;

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        fake = module.get(SquareClientFactory);
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        linkRepo = module.get(getRepositoryToken(SquareLocationLink));
        variationRepo = module.get(getRepositoryToken(SquareVariationLink));
        stateRepo = module.get(getRepositoryToken(SquareOAuthState));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        stateService = module.get(SquareOAuthStateService);
        tokenCrypto = module.get(SquareTokenCryptoService);
        squareTestUtil = module.get(SquareTestUtil);

        business = await seedBusiness(
            categoryRepo.manager.getRepository(Business),
            P,
        );
        otherBusiness = await seedBusiness(
            categoryRepo.manager.getRepository(Business),
            P,
            'other-business',
        );

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await stateRepo.delete({ businessId: business.id });
        await categoryRepo.manager
            .getRepository(Business)
            .delete([business.id, otherBusiness.id]);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        fake.reset();
        currentUser = {
            isOwner: true,
            locations: [],
        };
        testCtx.addCleanupFunction(async () => {
            // Every Square row cascades with its connection
            await connectionRepo.delete({ businessId: business.id });
        });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    function stubSquare(merchant = merchantId) {
        const obtainToken = jest.fn(
            (): Promise<Square.ObtainTokenResponse> =>
                Promise.resolve({
                    accessToken: `${P}-access`,
                    refreshToken: `${P}-refresh`,
                    expiresAt: '2026-11-27T00:00:00Z',
                    merchantId: merchant,
                    tokenType: 'bearer',
                }),
        );
        const getMerchant = jest.fn(
            (): Promise<Square.GetMerchantResponse> =>
                Promise.resolve({
                    merchant: {
                        id: merchant,
                        businessName: `${P} Bakery`,
                        country: 'US',
                    },
                }),
        );
        const revokeToken = jest.fn(
            (): Promise<Square.RevokeTokenResponse> =>
                Promise.resolve({ success: true }),
        );
        const listLocations = jest.fn(
            (): Promise<Square.ListLocationsResponse> =>
                Promise.resolve({
                    locations: [
                        {
                            id: `${P}-sq-loc-1`,
                            name: `${P} Kiosk`,
                            status: 'ACTIVE',
                            timezone: 'America/New_York',
                        },
                        {
                            id: `${P}-sq-loc-2`,
                            name: `${P} Truck`,
                            status: 'INACTIVE',
                            timezone: 'America/New_York',
                        },
                    ],
                }),
        );
        fake.appApi.oAuth.obtainToken = obtainToken;
        fake.appApi.oAuth.revokeToken = revokeToken;
        fake.tenantApi.merchants.get = getMerchant;
        const searchCatalog = jest.fn(
            (): Promise<Square.SearchCatalogObjectsResponse> =>
                Promise.resolve({
                    objects: [
                        {
                            type: 'ITEM',
                            id: `${P}-sq-item`,
                            itemData: {
                                name: `${P} Pie`,
                                variations: [
                                    {
                                        type: 'ITEM_VARIATION',
                                        id: `${P}-sq-var`,
                                        version: 3n,
                                        itemVariationData: {
                                            itemId: `${P}-sq-item`,
                                            name: 'Large',
                                        },
                                    },
                                ],
                            },
                        },
                    ],
                    latestTime: '2026-10-28T00:00:00.000Z',
                }),
        );
        fake.tenantApi.locations.list = listLocations;
        fake.tenantApi.catalog.search = searchCatalog;
        return {
            obtainToken,
            getMerchant,
            revokeToken,
            listLocations,
            searchCatalog,
        };
    }

    async function startState(): Promise<string> {
        const res = await request(app.getHttpServer())
            .post('/square/connections/authorize')
            .send({ businessId: business.id });
        expect(res.status).toBe(200);
        const url = new URL(
            (res.body as { authorizeUrl: string }).authorizeUrl,
        );
        const state = url.searchParams.get('state');
        expect(state).toBeTruthy();
        return state as string;
    }

    function callback(query: Record<string, string>) {
        return request(app.getHttpServer())
            .get('/square/oauth/callback')
            .query(query);
    }

    function expectOutcome(res: request.Response, outcome: string) {
        expect(res.status).toBe(302);
        const location = new URL(res.headers.location);
        expect(`${location.origin}${location.pathname}`).toBe(
            SQUARE_TEST_CONFIG.settingsUrl,
        );
        expect(location.searchParams.get('square')).toBe(outcome);
    }

    const findConnection = () =>
        connectionRepo.findOne({ where: { businessId: business.id } });

    /** Seeds a connection for `business` (cleaned up after the test). */
    async function seedOwn(overrides: Partial<SquareConnection> = {}) {
        const seeded = await squareTestUtil.seedConnection(
            P,
            business,
            overrides,
        );
        testCtx.addCleanupFunction(async () => {
            await connectionRepo.delete(seeded.id);
        });
        return seeded;
    }

    describe('start', () => {
        it('returns the Sandbox authorize URL with only the read scopes', async () => {
            const res = await request(app.getHttpServer())
                .post('/square/connections/authorize')
                .send({ businessId: business.id });
            expect(res.status).toBe(200);
            const raw = (res.body as { authorizeUrl: string }).authorizeUrl;
            const url = new URL(raw);
            expect(url.origin).toBe('https://connect.squareupsandbox.com');
            expect(url.pathname).toBe('/oauth2/authorize');
            expect(url.searchParams.get('client_id')).toBe(
                SQUARE_TEST_CONFIG.applicationId,
            );
            expect(raw).toContain(
                'scope=ORDERS_READ+ITEMS_READ+MERCHANT_PROFILE_READ',
            );
            expect(url.searchParams.has('session')).toBe(false);
        });
    });

    describe('callback', () => {
        it('stores a connected connection with encrypted tokens and the business name', async () => {
            const { obtainToken } = stubSquare();
            const state = await startState();

            currentUser = undefined; // Square's redirect carries no Bearer token
            const res = await callback({ code: 'auth-code', state });
            expectOutcome(res, 'connected');

            expect(obtainToken).toHaveBeenCalledWith(
                expect.objectContaining({
                    clientId: SQUARE_TEST_CONFIG.applicationId,
                    code: 'auth-code',
                    redirectUri: SQUARE_TEST_CONFIG.oauthRedirectUrl,
                    grantType: 'authorization_code',
                }),
            );
            const connection = await findConnection();
            expect(connection).toMatchObject({
                status: 'connected',
                merchantId,
                businessName: `${P} Bakery`,
                scopes: ['ORDERS_READ', 'ITEMS_READ', 'MERCHANT_PROFILE_READ'],
            });
            expect(connection?.accessToken).not.toBe(`${P}-access`);
            expect(connection?.refreshToken).not.toBe(`${P}-refresh`);
            expect(tokenCrypto.decrypt(connection!.accessToken!)).toBe(
                `${P}-access`,
            );
            expect(tokenCrypto.decrypt(connection!.refreshToken!)).toBe(
                `${P}-refresh`,
            );
            expect(connection?.accessTokenExpiresAt?.toISOString()).toBe(
                '2026-11-27T00:00:00.000Z',
            );
            // The merchant profile and both syncs used the new token
            expect(fake.tenantAccessTokens).toEqual([
                `${P}-access`,
                `${P}-access`,
                `${P}-access`,
            ]);
        });

        it('creates one disabled, unmapped location link per Square location', async () => {
            const { listLocations } = stubSquare();
            const state = await startState();

            currentUser = undefined;
            expectOutcome(await callback({ code: 'c', state }), 'connected');

            expect(listLocations).toHaveBeenCalledTimes(1);
            const links = await linkRepo.find({
                where: { connection: { businessId: business.id } },
                order: { squareLocationId: 'ASC' },
            });
            expect(links).toEqual([
                expect.objectContaining({
                    squareLocationId: `${P}-sq-loc-1`,
                    squareName: `${P} Kiosk`,
                    squareStatus: 'ACTIVE',
                    enabled: false,
                    locationId: null,
                }),
                expect.objectContaining({
                    squareLocationId: `${P}-sq-loc-2`,
                    squareStatus: 'INACTIVE',
                    enabled: false,
                    locationId: null,
                }),
            ]);
        });

        it('runs the full catalog sync and stores its cursor', async () => {
            const { searchCatalog } = stubSquare();
            const state = await startState();

            currentUser = undefined;
            expectOutcome(await callback({ code: 'c', state }), 'connected');

            expect(searchCatalog).toHaveBeenCalledTimes(1);
            expect(
                await variationRepo.findBy({
                    connection: { businessId: business.id },
                }),
            ).toEqual([
                expect.objectContaining({
                    squareVariationId: `${P}-sq-var`,
                    squareItemName: `${P} Pie`,
                    squareVersion: '3',
                    enabled: true,
                    reviewedAt: null,
                }),
            ]);
            expect((await findConnection())?.catalogSyncedAt).toBe(
                '2026-10-28T00:00:00.000Z',
            );
        });

        it('rejects a replayed state', async () => {
            const { obtainToken } = stubSquare();
            const state = await startState();
            expectOutcome(await callback({ code: 'c', state }), 'connected');
            await connectionRepo.delete({ businessId: business.id });

            const replay = await callback({ code: 'c', state });
            expectOutcome(replay, 'invalid_state');
            expect(obtainToken).toHaveBeenCalledTimes(1);
            expect(await findConnection()).toBeNull();
        });

        it('rejects a tampered state', async () => {
            const { obtainToken } = stubSquare();
            const state = await startState();
            const [header, payload, signature] = state.split('.');
            const forged = Buffer.from(
                JSON.stringify({
                    ...(JSON.parse(
                        Buffer.from(payload, 'base64url').toString(),
                    ) as object),
                    bid: otherBusiness.id,
                }),
            ).toString('base64url');

            const res = await callback({
                code: 'c',
                state: `${header}.${forged}.${signature}`,
            });
            expectOutcome(res, 'invalid_state');
            expect(obtainToken).not.toHaveBeenCalled();
            expect(await findConnection()).toBeNull();
            expect(
                await connectionRepo.findOne({
                    where: { businessId: otherBusiness.id },
                }),
            ).toBeNull();
        });

        it('rejects an expired state', async () => {
            const { obtainToken } = stubSquare();
            const state = await stateService.issue(
                { businessId: business.id, userId: null },
                -60,
            );

            const res = await callback({ code: 'c', state });
            expectOutcome(res, 'invalid_state');
            expect(obtainToken).not.toHaveBeenCalled();
            expect(await findConnection()).toBeNull();
        });

        it('rejects a missing state', async () => {
            const { obtainToken } = stubSquare();
            expectOutcome(await callback({ code: 'c' }), 'invalid_state');
            expect(obtainToken).not.toHaveBeenCalled();
        });

        it('stores nothing when the seller declines', async () => {
            const { obtainToken } = stubSquare();
            const state = await startState();

            const res = await callback({
                error: 'access_denied',
                error_description: 'user_denied',
                state,
            });
            expectOutcome(res, 'declined');
            expect(obtainToken).not.toHaveBeenCalled();
            expect(await findConnection()).toBeNull();
            // The declined state can't be used afterwards
            expectOutcome(
                await callback({ code: 'c', state }),
                'invalid_state',
            );
        });

        it('rejects a merchant already connected to another business', async () => {
            const other = await squareTestUtil.seedConnection(
                P,
                otherBusiness,
                { merchantId },
            );
            testCtx.addCleanupFunction(async () => {
                await connectionRepo.delete(other.id);
            });
            const { revokeToken } = stubSquare();
            const state = await startState();

            const res = await callback({ code: 'c', state });
            expectOutcome(res, 'merchant_in_use');
            expect(await findConnection()).toBeNull();
            // Revoking would also cut off the other business
            expect(revokeToken).not.toHaveBeenCalled();
            const otherReloaded = await connectionRepo.findOneByOrFail({
                id: other.id,
            });
            expect(otherReloaded).toMatchObject({
                status: 'connected',
                businessId: otherBusiness.id,
                accessToken: other.accessToken,
            });
        });

        it.each(['connected', 'disconnected'] as const)(
            'rejects a different merchant for a business that already has a %s connection, writing nothing',
            async (status) => {
                const existing = await seedOwn({
                    merchantId: `${P}-old-merchant`,
                    status,
                });
                const { revokeToken, listLocations, searchCatalog } =
                    stubSquare();
                const state = await startState();

                const res = await callback({ code: 'c', state });
                expectOutcome(res, 'business_has_other_merchant');
                expect(revokeToken).not.toHaveBeenCalled();
                expect(listLocations).not.toHaveBeenCalled();
                expect(searchCatalog).not.toHaveBeenCalled();
                expect(
                    await connectionRepo.findOneByOrFail({ id: existing.id }),
                ).toMatchObject({
                    merchantId: existing.merchantId,
                    status,
                    accessToken: existing.accessToken,
                    refreshToken: existing.refreshToken,
                    updatedAt: existing.updatedAt,
                });
                expect(
                    await connectionRepo.findOne({ where: { merchantId } }),
                ).toBeNull();
            },
        );

        it('connects a different merchant once the old disconnected connection is removed', async () => {
            const existing = await seedOwn({
                merchantId: `${P}-old-merchant`,
                status: 'disconnected',
            });
            stubSquare();

            const removed = await request(app.getHttpServer()).post(
                `/square/connections/${existing.id}/remove`,
            );
            expect(removed.status).toBe(204);

            const state = await startState();
            expectOutcome(await callback({ code: 'c', state }), 'connected');
            const connection = await findConnection();
            expect(connection).toMatchObject({
                merchantId,
                status: 'connected',
            });
            expect(connection?.id).not.toBe(existing.id);
        });

        it('lists business_has_other_merchant among the outcomes the frontend reads', () => {
            expect(SQUARE_OAUTH_OUTCOMES).toContain(
                'business_has_other_merchant',
            );
        });
    });

    describe('default order category', () => {
        it('pre-selects the "Square" category, matched case-insensitively', async () => {
            const category = await categoryRepo.save({
                businessId: business.id,
                name: 'square',
            });
            testCtx.addCleanupFunction(async () => {
                await categoryRepo.delete(category.id);
            });
            stubSquare();
            const state = await startState();

            expectOutcome(await callback({ code: 'c', state }), 'connected');
            expect((await findConnection())?.defaultOrderCategoryId).toBe(
                category.id,
            );
        });

        it('pre-selects the business\'s own "Square" category when the other business has one too', async () => {
            const [own, foreign] = await categoryRepo.save([
                { businessId: business.id, name: 'Square' },
                { businessId: otherBusiness.id, name: 'Square' },
            ]);
            testCtx.addCleanupFunction(async () => {
                await categoryRepo.delete([own.id, foreign.id]);
            });
            stubSquare();
            const state = await startState();

            expectOutcome(await callback({ code: 'c', state }), 'connected');
            expect((await findConnection())?.defaultOrderCategoryId).toBe(
                own.id,
            );
        });

        it('does not pre-select the other business\'s "Square" category', async () => {
            const foreign = await categoryRepo.save({
                businessId: otherBusiness.id,
                name: 'Square',
            });
            testCtx.addCleanupFunction(async () => {
                await categoryRepo.delete(foreign.id);
            });
            stubSquare();
            const state = await startState();

            expectOutcome(await callback({ code: 'c', state }), 'connected');
            expect((await findConnection())?.defaultOrderCategoryId).toBeNull();
        });

        it('leaves it empty when no "Square" category exists, and creates none', async () => {
            stubSquare();
            const state = await startState();
            const before = await categoryRepo.count();

            expectOutcome(await callback({ code: 'c', state }), 'connected');
            expect((await findConnection())?.defaultOrderCategoryId).toBeNull();
            expect(await categoryRepo.count()).toBe(before);
        });

        it('lets the owner set and clear it on one connection', async () => {
            const own = await seedOwn();
            const category = await categoryRepo.save({
                businessId: business.id,
                name: `${P}-online`,
            });
            testCtx.addCleanupFunction(async () => {
                await categoryRepo.delete(category.id);
            });

            const set = await request(app.getHttpServer())
                .patch(`/square/connections/${own.id}/default-category`)
                .send({ orderCategoryId: category.id });
            expect(set.status).toBe(200);
            expect(set.body).toMatchObject({
                id: own.id,
                defaultOrderCategoryId: category.id,
            });

            const cleared = await request(app.getHttpServer())
                .patch(`/square/connections/${own.id}/default-category`)
                .send({ orderCategoryId: null });
            expect(cleared.status).toBe(200);
            expect((await findConnection())?.defaultOrderCategoryId).toBeNull();
        });

        it('rejects a category that does not exist', async () => {
            const own = await seedOwn();

            const res = await request(app.getHttpServer())
                .patch(`/square/connections/${own.id}/default-category`)
                .send({ orderCategoryId: 9_999_999 });
            expect(res.status).toBe(400);
            expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
            expect((await findConnection())?.defaultOrderCategoryId).toBeNull();
        });

        it("rejects the other business's category as REFERENCE_NOT_FOUND", async () => {
            const own = await seedOwn();
            const foreign = await categoryRepo.save({
                businessId: otherBusiness.id,
                name: `${P}-foreign`,
            });
            testCtx.addCleanupFunction(async () => {
                await categoryRepo.delete(foreign.id);
            });

            const res = await request(app.getHttpServer())
                .patch(`/square/connections/${own.id}/default-category`)
                .send({ orderCategoryId: foreign.id });
            expect(res.status).toBe(400);
            const body = res.body as {
                details: { validationErrors: ValidationErrorResponse };
            };
            expect(body.details.validationErrors.errorPayload).toContainEqual({
                errorCode: 'REFERENCE_NOT_FOUND',
                fields: ['orderCategoryId'],
            });
            expect((await findConnection())?.defaultOrderCategoryId).toBeNull();
        });
    });

    describe('disconnect and reconnect', () => {
        it('revokes, sets disconnected and wipes tokens; reconnecting the same merchant reuses the row and keeps its links', async () => {
            const { revokeToken } = stubSquare();
            expectOutcome(
                await callback({ code: 'c', state: await startState() }),
                'connected',
            );
            const connected = await findConnection();
            // A user choice on a synced link, which reconnecting must keep
            const [variation] = await variationRepo.findBy({
                connection: { businessId: business.id },
            });
            await variationRepo.update(variation.id, {
                enabled: false,
                mappingSource: 'manual',
            });
            const linksBefore = await linkRepo.find({
                where: { connection: { businessId: business.id } },
                order: { id: 'ASC' },
            });

            const res = await request(app.getHttpServer()).delete(
                `/square/connections/${connected?.id}`,
            );
            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({
                id: connected?.id,
                status: 'disconnected',
            });
            expect(revokeToken).toHaveBeenCalledWith(
                {
                    clientId: SQUARE_TEST_CONFIG.applicationId,
                    merchantId,
                },
                {
                    headers: {
                        Authorization: expect.stringMatching(
                            /^Client .+/,
                        ) as unknown,
                    },
                },
            );
            const disconnected = await findConnection();
            expect(disconnected).toMatchObject({
                id: connected?.id,
                status: 'disconnected',
                accessToken: null,
                refreshToken: null,
                merchantId,
            });

            stubSquare();
            expectOutcome(
                await callback({ code: 'c2', state: await startState() }),
                'connected',
            );
            const reconnected = await findConnection();
            expect(reconnected?.id).toBe(connected?.id);
            expect(reconnected?.status).toBe('connected');
            expect(
                tokenCrypto.decrypt(reconnected?.accessToken as string),
            ).toBe(`${P}-access`);
            expect(
                (
                    await linkRepo.find({
                        where: { connection: { businessId: business.id } },
                        order: { id: 'ASC' },
                    })
                ).map((l) => l.id),
            ).toEqual(linksBefore.map((l) => l.id));
            expect(
                await variationRepo.findOneByOrFail({ id: variation.id }),
            ).toMatchObject({ enabled: false, mappingSource: 'manual' });
        });

        it('keeps a chosen default category across a reconnect', async () => {
            const category = await categoryRepo.save({
                businessId: business.id,
                name: `${P}-kept`,
            });
            testCtx.addCleanupFunction(async () => {
                await categoryRepo.delete(category.id);
            });
            await seedOwn({
                merchantId,
                status: 'disconnected',
                accessToken: null,
                refreshToken: null,
                defaultOrderCategoryId: category.id,
            });
            stubSquare();

            expectOutcome(
                await callback({ code: 'c', state: await startState() }),
                'connected',
            );
            expect((await findConnection())?.defaultOrderCategoryId).toBe(
                category.id,
            );
        });

        it('lists needs_reauth, and reconnecting sets it back to connected with new tokens', async () => {
            const stale = await seedOwn({
                merchantId,
                status: 'needs_reauth',
            });
            stubSquare();

            const list = await request(app.getHttpServer()).get(
                '/square/connections',
            );
            expect(list.status).toBe(200);
            expect(list.body).toContainEqual(
                expect.objectContaining({
                    id: stale.id,
                    businessId: business.id,
                    status: 'needs_reauth',
                }),
            );

            expectOutcome(
                await callback({ code: 'c', state: await startState() }),
                'connected',
            );
            const reconnected = await findConnection();
            expect(reconnected?.id).toBe(stale.id);
            expect(reconnected?.status).toBe('connected');
            expect(
                tokenCrypto.decrypt(reconnected?.accessToken as string),
            ).toBe(`${P}-access`);
        });

        it('does not call Square when already disconnected', async () => {
            const own = await seedOwn({
                status: 'disconnected',
                accessToken: null,
                refreshToken: null,
            });
            const { revokeToken } = stubSquare();

            const res = await request(app.getHttpServer()).delete(
                `/square/connections/${own.id}`,
            );
            expect(res.status).toBe(200);
            expect(revokeToken).not.toHaveBeenCalled();
        });
    });
});
