import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square, SquareError } from 'square';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { OrderCategory } from '../../orders/entities/order-category.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SquareClientFactory } from '../client/square-client.factory';
import {
    SquareReauthRequiredException,
    SquareUpstreamException,
} from '../client/square-error-boundary';
import { SquareConnection } from '../entities/square-connection.entity';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';
import { getSquareTestingModule } from '../utils/square-testing.module';
import { SquareTestUtil } from '../utils/square-test.util';
import { SquareConnectionService } from './square-connection.service';

const P = `t${Date.now()}`;

describe('SquareConnection', () => {
    let module: TestingModule;
    let connectionRepo: Repository<SquareConnection>;
    let categoryRepo: Repository<OrderCategory>;
    let businessRepo: Repository<Business>;
    let tenantRepo: Repository<Tenant>;
    let squareTestUtil: SquareTestUtil;
    let tenant: Tenant;
    let business: Business;
    let otherBusiness: Business;
    let testCtx: DatabaseTestContext;
    let connectionService: SquareConnectionService;
    let fake: FakeSquareClientFactory;

    beforeAll(async () => {
        module = await getSquareTestingModule();
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        businessRepo = categoryRepo.manager.getRepository(Business);
        squareTestUtil = module.get(SquareTestUtil);
        connectionService = module.get(SquareConnectionService);
        fake = module.get(SquareClientFactory);
        tenant = await module.get(LocationTestUtil).seedTenant(P);
        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
    });

    afterAll(async () => {
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete([business.id, otherBusiness.id]);
        await module.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        fake.reset();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function seed(
        forBusiness: Business = business,
        overrides: Partial<SquareConnection> = {},
    ) {
        const connection = await squareTestUtil.seedConnection(
            P,
            forBusiness,
            tenant,
            overrides,
        );
        testCtx.addCleanupFunction(async () => {
            await connectionRepo.delete(connection.id);
        });
        return connection;
    }

    it('sets the default order category to null when the category is deleted', async () => {
        const category = await categoryRepo.save({
            businessId: business.id,
            name: `${P}-Square`,
        });
        testCtx.addCleanupFunction(async () => {
            await categoryRepo.delete(category.id);
        });
        const connection = await seed(business, {
            defaultOrderCategoryId: category.id,
        });

        await categoryRepo.delete(category.id);

        const reloaded = await connectionRepo.findOneByOrFail({
            id: connection.id,
        });
        expect(reloaded.defaultOrderCategoryId).toBeNull();
    });

    it('allows one connection per business', async () => {
        await seed(business);
        await expect(
            squareTestUtil.seedConnection(`${P}-dup`, business, tenant),
        ).rejects.toThrow();
    });

    it('rejects a merchant already linked to another business', async () => {
        const first = await seed(business);
        await expect(
            squareTestUtil.seedConnection(P, otherBusiness, tenant, {
                merchantId: first.merchantId,
            }),
        ).rejects.toThrow();
    });

    it('lists every connection with its business, merchant name and status, and no tokens', async () => {
        const a = await seed(business);
        const b = await seed(otherBusiness, { status: 'needs_reauth' });

        const list = await connectionService.list();
        const ours = list.filter((c) => [a.id, b.id].includes(c.id));

        expect(ours).toEqual(
            expect.arrayContaining([
                {
                    id: a.id,
                    businessId: business.id,
                    businessName: business.name,
                    merchantName: `${P}-business`,
                    status: 'connected',
                    defaultOrderCategoryId: null,
                },
                expect.objectContaining({
                    id: b.id,
                    businessId: otherBusiness.id,
                    status: 'needs_reauth',
                }),
            ]),
        );
        expect(ours).toHaveLength(2);
        expect(JSON.stringify(ours)).not.toMatch(/token/i);
    });

    it('404s an unknown connection id', async () => {
        await expect(connectionService.getById(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
        await expect(connectionService.disconnect(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
        await expect(
            connectionService.setDefaultOrderCategory(9_999_999, null),
        ).rejects.toThrow(NotFoundException);
    });

    describe('disconnect', () => {
        it('revokes by merchant and disconnects only that connection', async () => {
            const target = await seed(business);
            const other = await seed(otherBusiness);
            const revokeToken = jest.fn(
                (): Promise<Square.RevokeTokenResponse> =>
                    Promise.resolve({ success: true }),
            );
            fake.appApi.oAuth.revokeToken = revokeToken;

            const dto = await connectionService.disconnect(target.id);

            expect(dto).toMatchObject({
                id: target.id,
                status: 'disconnected',
            });
            expect(revokeToken).toHaveBeenCalledTimes(1);
            expect(revokeToken).toHaveBeenCalledWith(
                expect.objectContaining({ merchantId: target.merchantId }),
                expect.anything(),
            );
            expect(
                await connectionRepo.findOneByOrFail({ id: target.id }),
            ).toMatchObject({
                status: 'disconnected',
                accessToken: null,
                refreshToken: null,
                merchantId: target.merchantId,
            });
            expect(
                await connectionRepo.findOneByOrFail({ id: other.id }),
            ).toMatchObject({
                status: 'connected',
                accessToken: other.accessToken,
            });
        });
    });

    describe('callTenant', () => {
        it('sets needs_reauth when Square returns 401, and refuses later calls without calling Square', async () => {
            const connection = await seed();
            const list = jest.fn(() =>
                Promise.reject(
                    new SquareError({
                        statusCode: 401,
                        body: {
                            errors: [
                                {
                                    category: 'AUTHENTICATION_ERROR',
                                    code: 'UNAUTHORIZED',
                                    detail: `${P}-access-token`,
                                },
                            ],
                        },
                    }),
                ),
            );
            fake.tenantApi.locations.list = list;

            const err: unknown = await connectionService
                .callTenant(connection, (api) => api.locations.list())
                .catch((e: unknown) => e);

            expect(err).toBeInstanceOf(SquareReauthRequiredException);
            expect(
                JSON.stringify(
                    (err as SquareReauthRequiredException).getResponse(),
                ),
            ).not.toContain(`${P}-access-token`);
            expect((err as Error).message).not.toContain(`${P}-access-token`);
            const reloaded = await connectionRepo.findOneByOrFail({
                id: connection.id,
            });
            expect(reloaded.status).toBe('needs_reauth');

            await expect(
                connectionService.callTenant(reloaded, (api) =>
                    api.locations.list(),
                ),
            ).rejects.toBeInstanceOf(SquareReauthRequiredException);
            expect(list).toHaveBeenCalledTimes(1);
        });

        it('leaves the connection connected on other Square failures', async () => {
            const connection = await seed();
            fake.tenantApi.locations.list = () =>
                Promise.reject(new SquareError({ statusCode: 500 }));

            await expect(
                connectionService.callTenant(connection, (api) =>
                    api.locations.list(),
                ),
            ).rejects.toBeInstanceOf(SquareUpstreamException);
            expect(
                (await connectionRepo.findOneByOrFail({ id: connection.id }))
                    .status,
            ).toBe('connected');
        });

        it('does not revive a disconnected connection', async () => {
            const connection = await seed();
            await connectionService.markDisconnected(connection.id);

            await connectionService.markNeedsReauth(connection);

            expect(
                (await connectionRepo.findOneByOrFail({ id: connection.id }))
                    .status,
            ).toBe('disconnected');
        });
    });
});
