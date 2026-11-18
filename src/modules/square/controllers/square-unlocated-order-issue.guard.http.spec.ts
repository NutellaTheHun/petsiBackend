import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import { atTenantLocations } from '../../../test/at-tenant-locations';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { Order } from '../../orders/entities/order.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SquareClientFactory } from '../client/square-client.factory';
import { SquareOrderIssueDto } from '../dto/square-order-issue.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareOrderLink } from '../entities/square-order-link.entity';
import { SquareUnresolvedLine } from '../entities/square-unresolved-line.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import { SquareOrderIngestService } from '../services/square-order-ingest.service';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';
import { SquareTestUtil } from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';

const P = `t${Date.now()}`;

const SQ_UNMAPPED = `${P}-sq-unmapped`;
const VAR_PIE = `${P}-var-pie`;

const pickup = (withName: boolean): Square.Fulfillment => ({
    type: 'PICKUP',
    pickupDetails: {
        pickupAt: '2026-11-02T15:00:00Z',
        recipient: withName
            ? { displayName: 'Jane Doe', phoneNumber: '555-0100' }
            : { phoneNumber: '555-0100' },
    },
});

let orderSeq = 0;
const squareOrder = (overrides: Partial<Square.Order> = {}): Square.Order => ({
    id: `${P}-order-${++orderSeq}`,
    locationId: SQ_UNMAPPED,
    state: 'OPEN',
    version: 1,
    fulfillments: [pickup(true)],
    lineItems: [
        { uid: 'l-pie', quantity: '1', name: 'Pie', catalogObjectId: VAR_PIE },
    ],
    ...overrides,
});

/**
 * The owner's queue of a connection's order issues with no Petsi location
 * (`/square/connections/:connectionId/order-issues`): owner-only access, and
 * mapping the Square location then retrying moves the issue onto that
 * location's queue.
 */
describe('square unlocated order issue controller (owner + relocation)', () => {
    let app: INestApplication<App>;
    let fake: FakeSquareClientFactory;
    let ingest: SquareOrderIngestService;
    let issueRepo: Repository<SquareOrderIssue>;
    let orderRepo: Repository<Order>;
    let orderLinkRepo: Repository<SquareOrderLink>;
    let unresolvedRepo: Repository<SquareUnresolvedLine>;
    let locationLinkRepo: Repository<SquareLocationLink>;
    let connectionRepo: Repository<SquareConnection>;
    let menuItemRepo: Repository<MenuItem>;
    let sizeRepo: Repository<MenuItemSize>;
    let locationRepo: Repository<Location>;
    let tenantRepo: Repository<Tenant>;
    let testCtx: DatabaseTestContext;

    let tenant: Tenant;
    let business: Business;
    let location: Location;
    let connection: SquareConnection;
    let unmappedLink: SquareLocationLink;
    let currentUser: TestUser | undefined;

    const owner: TestUser = { isOwner: true, locations: [] };
    const at = (locationId: number, ...roles: string[]): TestUser => ({
        isOwner: false,
        locations: [{ locationId, roles }],
    });

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        fake = module.get(SquareClientFactory);
        ingest = module.get(SquareOrderIngestService);
        issueRepo = module.get(getRepositoryToken(SquareOrderIssue));
        orderRepo = module.get(getRepositoryToken(Order));
        orderLinkRepo = module.get(getRepositoryToken(SquareOrderLink));
        unresolvedRepo = module.get(getRepositoryToken(SquareUnresolvedLine));
        locationLinkRepo = module.get(getRepositoryToken(SquareLocationLink));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        locationRepo = module.get(getRepositoryToken(Location));
        tenantRepo = module.get(getRepositoryToken(Tenant));

        // Catalog and locations share one business (orders need it)
        business = await seedBusiness(
            sizeRepo.manager.getRepository(Business),
            P,
        );
        ({
            tenant,
            locations: [location],
        } = await module
            .get(LocationTestUtil)
            .seedLocations(P, undefined, 1, business));
        const large = await sizeRepo.save({
            businessId: business.id,
            name: `${P} Large`,
        });
        const pie = await menuItemRepo.save(
            menuItemRepo.create({
                businessId: business.id,
                name: `${P} Pie`,
                type: MENU_ITEM_TYPES.SINGLE,
                sizes: [large],
            }),
        );
        connection = await module
            .get(SquareTestUtil)
            .seedConnection(P, business);
        // Enabled, but its Petsi location is gone: orders become
        // location_unmapped issues with no location
        unmappedLink = await locationLinkRepo.save({
            connectionId: connection.id,
            squareLocationId: SQ_UNMAPPED,
            squareName: `${P} Unmapped`,
            enabled: true,
            locationId: null,
        });
        await module
            .get<
                Repository<SquareVariationLink>
            >(getRepositoryToken(SquareVariationLink))
            .save({
                connectionId: connection.id,
                squareVariationId: VAR_PIE,
                squareItemId: `${P}-item-pie`,
                squareItemName: 'Pie',
                squareVariationName: 'Large',
                menuItemId: pie.id,
                menuItemSizeId: large.id,
            });

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await orderRepo.delete({ locationId: atTenantLocations(tenant.id) });
        // Every Square row cascades with its connection
        await connectionRepo.delete(connection.id);
        await menuItemRepo.delete({ businessId: business.id });
        await sizeRepo.delete({ businessId: business.id });
        await locationRepo.delete({ tenantId: tenant.id });
        await tenantRepo.delete(tenant.id);
        await sizeRepo.manager.getRepository(Business).delete(business.id);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        fake.reset();
        currentUser = owner;
        testCtx.addCleanupFunction(async () => {
            await locationLinkRepo.update(
                { id: unmappedLink.id },
                { locationId: null, enabled: true },
            );
            await issueRepo.delete({ connectionId: connection.id });
            await unresolvedRepo.delete({ connectionId: connection.id });
            await orderLinkRepo.delete({ connectionId: connection.id });
            await orderRepo.delete({
                locationId: atTenantLocations(tenant.id),
            });
        });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    /** A webhook-style ingest at the unmapped Square location. */
    async function seedUnlocatedIssue(
        order = squareOrder(),
    ): Promise<{ order: Square.Order; issue: SquareOrderIssue }> {
        const result = await ingest.ingest(connection, order);
        if (result.outcome !== 'rejected') throw new Error(result.outcome);
        const issue = await issueRepo.findOneByOrFail({ id: result.issueId });
        return { order, issue };
    }

    const base = (connectionId = connection.id) =>
        `/square/connections/${connectionId}/order-issues`;
    const list = (connectionId = connection.id) =>
        request(app.getHttpServer()).get(base(connectionId));
    const retry = (id: number, connectionId = connection.id) =>
        request(app.getHttpServer()).post(`${base(connectionId)}/${id}/retry`);
    const dismiss = (id: number, connectionId = connection.id) =>
        request(app.getHttpServer()).post(
            `${base(connectionId)}/${id}/dismiss`,
        );
    const locationIssues = (status: string) =>
        request(app.getHttpServer())
            .get(`/square/locations/${location.id}/order-issues`)
            .query({ status });

    /** The owner maps the Square location to `location`. */
    async function mapLocation(): Promise<void> {
        const res = await request(app.getHttpServer())
            .patch(
                `/square/connections/${connection.id}/location-links/${unmappedLink.id}/location`,
            )
            .send({ locationId: location.id });
        expect(res.status).toBe(200);
    }

    it("lists the connection's unlocated issues for the owner, not located ones", async () => {
        const { issue } = await seedUnlocatedIssue();
        await issueRepo.save({
            connectionId: connection.id,
            squareLocationId: `${P}-sq-main`,
            locationId: location.id,
            squareOrderId: `${P}-located`,
            squareVersion: '1',
            reason: 'validation_failed',
            detail: null,
            lastAttemptAt: new Date(),
        });

        const res = await list();

        expect(res.status).toBe(200);
        expect(res.body as SquareOrderIssueDto[]).toEqual([
            expect.objectContaining({
                id: issue.id,
                reason: 'location_unmapped',
                locationId: null,
                squareLocationId: SQ_UNMAPPED,
                status: 'open',
            }),
        ]);
    });

    it.each([
        ['an admin', () => at(location.id, 'admin')],
        ['a manager', () => at(location.id, 'manager')],
    ])('rejects %s with 403', async (_label, user) => {
        const { issue } = await seedUnlocatedIssue();
        currentUser = user();

        expect((await list()).status).toBe(403);
        expect((await retry(issue.id)).status).toBe(403);
        expect((await dismiss(issue.id)).status).toBe(403);
        expect((await issueRepo.findOneByOrFail({ id: issue.id })).status).toBe(
            'open',
        );
    });

    it('rejects an unauthenticated caller with 401', async () => {
        currentUser = undefined;
        expect((await list()).status).toBe(401);
    });

    it('404s for an unknown connection, and for a located issue', async () => {
        const { issue } = await seedUnlocatedIssue();
        const located = await issueRepo.save({
            connectionId: connection.id,
            squareLocationId: `${P}-sq-main`,
            locationId: location.id,
            squareOrderId: `${P}-located-404`,
            squareVersion: '1',
            reason: 'validation_failed',
            detail: null,
            lastAttemptAt: new Date(),
        });

        expect((await list(9_999_999)).status).toBe(404);
        expect((await retry(issue.id, 9_999_999)).status).toBe(404);
        expect((await dismiss(issue.id, 9_999_999)).status).toBe(404);
        expect((await dismiss(located.id)).status).toBe(404);
    });

    it('dismisses an unlocated issue for the owner', async () => {
        const { issue } = await seedUnlocatedIssue();

        const res = await dismiss(issue.id);

        expect(res.status).toBe(200);
        expect((res.body as SquareOrderIssueDto).status).toBe('dismissed');
        expect((await list()).body).toEqual([]);
    });

    it('after mapping the location, retry imports the order and the issue moves to the location', async () => {
        const { order, issue } = await seedUnlocatedIssue();
        await mapLocation();
        fake.tenantApi.orders.get = () =>
            Promise.resolve({ order: { ...order, version: 2 } });

        const res = await retry(issue.id);

        expect(res.status).toBe(200);
        const dto = res.body as SquareOrderIssueDto;
        expect(dto).toMatchObject({
            status: 'resolved',
            locationId: location.id,
        });
        const link = await orderLinkRepo.findOneByOrFail({
            connectionId: connection.id,
            squareOrderId: order.id!,
        });
        expect(dto.orderId).toBe(link.orderId);
        expect(
            (await orderRepo.findOneByOrFail({ id: link.orderId! })).locationId,
        ).toBe(location.id);

        expect((await list()).body).toEqual([]);
        currentUser = at(location.id, 'manager');
        const atLocation = await locationIssues('resolved');
        expect(
            (atLocation.body as SquareOrderIssueDto[]).map((i) => i.id),
        ).toEqual([issue.id]);
    });

    it('after mapping the location, a retry that is still rejected relocates the open issue', async () => {
        const { order, issue } = await seedUnlocatedIssue(
            squareOrder({ fulfillments: [pickup(false)] }),
        );
        await mapLocation();
        fake.tenantApi.orders.get = () =>
            Promise.resolve({ order: { ...order, version: 2 } });

        const res = await retry(issue.id);

        expect(res.status).toBe(200);
        expect(res.body as SquareOrderIssueDto).toMatchObject({
            status: 'open',
            reason: 'validation_failed',
            locationId: location.id,
        });
        expect((await list()).body).toEqual([]);
        currentUser = at(location.id, 'manager');
        const atLocation = await locationIssues('open');
        expect(
            (atLocation.body as SquareOrderIssueDto[]).map((i) => i.id),
        ).toEqual([issue.id]);
    });
});
