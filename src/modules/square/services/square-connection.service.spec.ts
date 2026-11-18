import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square, SquareError } from 'square';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { OrderCategory } from '../../orders/entities/order-category.entity';
import { SquareClientFactory } from '../client/square-client.factory';
import {
    SquareConnectionHasOrdersException,
    SquareConnectionNotDisconnectedException,
    SquareReauthRequiredException,
    SquareUpstreamException,
} from '../client/square-error-boundary';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { Order } from '../../orders/entities/order.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SquareCategoryLink } from '../entities/square-category-link.entity';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareItemHint } from '../entities/square-item-hint.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareOrderLink } from '../entities/square-order-link.entity';
import { SquareSizeAlias } from '../entities/square-size-alias.entity';
import { SquareUnresolvedLine } from '../entities/square-unresolved-line.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import { SquareWebhookReceipt } from '../entities/square-webhook-receipt.entity';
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
    let squareTestUtil: SquareTestUtil;
    let business: Business;
    let otherBusiness: Business;
    let tenant: Tenant;
    let location: Location;
    let orderRepo: Repository<Order>;
    let testCtx: DatabaseTestContext;
    let connectionService: SquareConnectionService;
    let fake: FakeSquareClientFactory;

    beforeAll(async () => {
        module = await getSquareTestingModule();
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        categoryRepo = module.get(getRepositoryToken(OrderCategory));
        businessRepo = categoryRepo.manager.getRepository(Business);
        squareTestUtil = module.get(SquareTestUtil);
        connectionService = module.get(SquareConnectionService);
        fake = module.get(SquareClientFactory);
        orderRepo = module.get(getRepositoryToken(Order));
        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({
            tenant,
            locations: [location],
        } = await module
            .get(LocationTestUtil)
            .seedLocations(P, undefined, 1, business));
    });

    afterAll(async () => {
        const m = businessRepo.manager;
        await m.getRepository(Location).delete({ tenantId: tenant.id });
        await m.getRepository(Tenant).delete(tenant.id);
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
            squareTestUtil.seedConnection(`${P}-dup`, business),
        ).rejects.toThrow();
    });

    it('rejects a merchant already linked to another business', async () => {
        const first = await seed(business);
        await expect(
            squareTestUtil.seedConnection(P, otherBusiness, {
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

    describe('remove', () => {
        const ROW_ENTITIES = [
            SquareLocationLink,
            SquareCategoryLink,
            SquareItemHint,
            SquareSizeAlias,
            SquareVariationLink,
            SquareModifierLink,
            SquareOrderLink,
            SquareOrderIssue,
            SquareUnresolvedLine,
            SquareWebhookReceipt,
        ] as const;

        /** One row in every Square table, plus an order link with no order. */
        async function seedSquareRows(connection: SquareConnection) {
            const m = connectionRepo.manager;
            const c = { connectionId: connection.id };
            const tag = `${P}-${connection.id}`;
            const locationLink = await m.save(SquareLocationLink, {
                ...c,
                squareLocationId: `${tag}-loc`,
                squareName: `${tag} Kiosk`,
                locationId: location.id,
            });
            await m.save(SquareCategoryLink, {
                ...c,
                squareCategoryId: `${tag}-cat`,
                squareName: `${tag} Pies`,
            });
            await m.save(SquareItemHint, {
                ...c,
                squareItemId: `${tag}-item`,
                squareItemName: `${tag} Pie`,
            });
            await m.save(SquareSizeAlias, {
                ...c,
                squareVariationName: `${tag} large`,
            });
            await m.save(SquareVariationLink, {
                ...c,
                squareVariationId: `${tag}-var`,
                squareItemId: `${tag}-item`,
                squareItemName: `${tag} Pie`,
                squareVariationName: 'Large',
            });
            await m.save(SquareModifierLink, {
                ...c,
                squareModifierId: `${tag}-mod`,
                squareModifierListId: `${tag}-modlist`,
                squareModifierListName: 'Flavor',
                squareModifierName: 'Apple',
            });
            // Orphaned: the Petsi order was deleted
            await m.save(SquareOrderLink, {
                ...c,
                squareOrderId: `${tag}-orphan`,
                squareVersion: '1',
                locationLinkId: locationLink.id,
                orderId: null,
            });
            // Rejected: no Petsi order was ever created
            await m.save(SquareOrderIssue, {
                ...c,
                squareLocationId: `${tag}-loc`,
                locationId: location.id,
                squareOrderId: `${tag}-rejected`,
                squareVersion: '1',
                reason: 'validation_failed',
                lastAttemptAt: new Date(),
            });
            await m.save(SquareUnresolvedLine, {
                ...c,
                locationId: location.id,
                squareOrderId: `${tag}-rejected`,
                squareLineUid: 'l-1',
                reason: 'ad_hoc',
                quantity: 1,
            });
            await m.save(SquareWebhookReceipt, {
                ...c,
                eventId: `${tag}-event`,
                type: 'order.updated',
            });
            return locationLink;
        }

        async function countSquareRows(connectionId: number) {
            const counts = await Promise.all(
                ROW_ENTITIES.map((entity) =>
                    connectionRepo.manager.countBy(entity, { connectionId }),
                ),
            );
            return counts.reduce((a, b) => a + b, 0);
        }

        it('refuses a connection that is not disconnected, deleting nothing', async () => {
            const connection = await seed(business, { status: 'needs_reauth' });
            await seedSquareRows(connection);

            await expect(
                connectionService.remove(connection.id),
            ).rejects.toBeInstanceOf(SquareConnectionNotDisconnectedException);

            expect(await connectionRepo.existsBy({ id: connection.id })).toBe(
                true,
            );
            expect(await countSquareRows(connection.id)).toBe(
                ROW_ENTITIES.length,
            );
        });

        it('refuses with 409 while an order link has a Petsi order, deleting nothing', async () => {
            const connection = await seed(business, { status: 'disconnected' });
            const locationLink = await seedSquareRows(connection);
            const order = await orderRepo.save({
                locationId: location.id,
                recipient: `${P} Jane`,
                fulfillmentDate: new Date('2026-11-02T15:00:00Z'),
                fulfillmentType: 'pickup',
            });
            testCtx.addCleanupFunction(async () => {
                await orderRepo.delete(order.id);
            });
            await connectionRepo.manager.save(SquareOrderLink, {
                connectionId: connection.id,
                squareOrderId: `${P}-live`,
                squareVersion: '1',
                locationLinkId: locationLink.id,
                orderId: order.id,
                status: 'detached',
            });

            const err: unknown = await connectionService
                .remove(connection.id)
                .catch((e: unknown) => e);

            expect(err).toBeInstanceOf(SquareConnectionHasOrdersException);
            expect(
                (err as SquareConnectionHasOrdersException).getStatus(),
            ).toBe(409);
            expect(await connectionRepo.existsBy({ id: connection.id })).toBe(
                true,
            );
            expect(await countSquareRows(connection.id)).toBe(
                ROW_ENTITIES.length + 1,
            );
        });

        it('hard-deletes a disconnected connection with only orphaned or rejected order links, cascading every Square table', async () => {
            const connection = await seed(business, { status: 'disconnected' });
            const other = await seed(otherBusiness, { status: 'disconnected' });
            await seedSquareRows(connection);
            await seedSquareRows(other);

            await connectionService.remove(connection.id);

            expect(await connectionRepo.existsBy({ id: connection.id })).toBe(
                false,
            );
            expect(await countSquareRows(connection.id)).toBe(0);
            // The other business's connection is untouched
            expect(await countSquareRows(other.id)).toBe(ROW_ENTITIES.length);

            // The business is free to connect a different merchant
            const replacement = await seed(business, {
                merchantId: `${P}-new-merchant`,
            });
            expect(replacement.businessId).toBe(business.id);
        });

        it('404s an unknown connection id', async () => {
            await expect(connectionService.remove(9_999_999)).rejects.toThrow(
                NotFoundException,
            );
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
