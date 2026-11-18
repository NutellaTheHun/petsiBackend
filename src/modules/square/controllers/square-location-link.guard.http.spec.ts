import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SquareClientFactory } from '../client/square-client.factory';
import { SquareLocationLinkDto } from '../dto/square-location-link.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';
import { SquareTestUtil } from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';
import { SQUARE_RESYNC_THROTTLE } from './square-location-link.controller';

const P = `t${Date.now()}`;

describe('square location link controller (access + wiring)', () => {
    let app: INestApplication;
    let linkRepo: Repository<SquareLocationLink>;
    let locationRepo: Repository<Location>;
    let tenantRepo: Repository<Tenant>;
    let businessRepo: Repository<Business>;
    let connectionRepo: Repository<SquareConnection>;
    let fake: FakeSquareClientFactory;
    let testCtx: DatabaseTestContext;

    let tenant: Tenant;
    let business: Business;
    let otherBusiness: Business;
    let location: Location;
    let connection: SquareConnection;
    let otherConnection: SquareConnection;
    let currentUser: TestUser | undefined;

    const owner = (): TestUser => ({
        // Read by the tenant-scoped GET /locations
        tenantId: tenant.id,
        isOwner: true,
        locations: [],
    });
    const linksUrl = (path = '', connectionId = connection.id) =>
        `/square/connections/${connectionId}/location-links${path}`;

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        linkRepo = module.get(getRepositoryToken(SquareLocationLink));
        locationRepo = module.get(getRepositoryToken(Location));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        businessRepo = module.get(getRepositoryToken(Business));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        fake = module.get(SquareClientFactory);

        ({
            tenant,
            business,
            locations: [location],
        } = await module.get(LocationTestUtil).seedLocations(P, undefined, 1));
        otherBusiness = await businessRepo.save({ name: `${P}-other` });
        const squareTestUtil = module.get(SquareTestUtil);
        connection = await squareTestUtil.seedConnection(P, business);
        otherConnection = await squareTestUtil.seedConnection(P, otherBusiness);

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        // Every Square row cascades with its connection
        await connectionRepo.delete([connection.id, otherConnection.id]);
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete([business.id, otherBusiness.id]);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        currentUser = owner();
        fake.reset();
        // Enabling and re-syncing search Square; no orders come back
        fake.tenantApi.orders.search = () => Promise.resolve({});
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function seedLink(
        suffix: string,
        overrides: Partial<SquareLocationLink> = {},
    ): Promise<SquareLocationLink> {
        const link = await linkRepo.save({
            connectionId: connection.id,
            squareLocationId: `${P}-${suffix}`,
            squareName: `${P} ${suffix}`,
            squareStatus: 'ACTIVE',
            timezone: 'America/New_York',
            ...overrides,
        });
        testCtx.addCleanupFunction(async () => {
            await linkRepo.delete(link.id);
        });
        return link;
    }

    const server = () => request(app.getHttpServer());

    it('lists links without connection or timestamp internals', async () => {
        const link = await seedLink('list');
        const res = await server().get(linksUrl());
        expect(res.status).toBe(200);
        expect(res.body).toEqual([
            {
                id: link.id,
                squareLocationId: `${P}-list`,
                squareName: `${P} list`,
                squareStatus: 'ACTIVE',
                timezone: 'America/New_York',
                squareAddress: null,
                pickupHandling: 'as_is',
                deliveryAddressOverride: null,
                enabled: false,
                locationId: null,
            },
        ]);
    });

    it('lets the owner set the pickup rule, warning on an enabled link', async () => {
        const link = await seedLink('pickup-rule', {
            enabled: true,
            locationId: location.id,
            squareAddress: '1 Park St',
        });
        const res = await server()
            .patch(linksUrl(`/${link.id}/pickup-rule`))
            .send({
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: '9 Spot Rd',
            });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            link: {
                id: link.id,
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: '9 Spot Rd',
            },
            warnings: ['pickup_rule_new_orders_only'],
        });
    });

    it('rejects deliver_to_spot without an address with 400 VALIDATION_ERROR', async () => {
        const link = await seedLink('pickup-no-address');
        const res = await server()
            .patch(linksUrl(`/${link.id}/pickup-rule`))
            .send({ pickupHandling: 'deliver_to_spot' });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('rejects an unknown pickup rule with 400 INVALID_REQUEST', async () => {
        const link = await seedLink('pickup-bad-value');
        const res = await server()
            .patch(linksUrl(`/${link.id}/pickup-rule`))
            .send({ pickupHandling: 'teleport' });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: 'INVALID_REQUEST' });
    });

    it('rejects enabling an unmapped link with 400 VALIDATION_ERROR', async () => {
        const link = await seedLink('unmapped');
        const res = await server()
            .patch(linksUrl(`/${link.id}/enabled`))
            .send({ enabled: true });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('maps and enables a link', async () => {
        const link = await seedLink('mapped');
        const mapped = await server()
            .patch(linksUrl(`/${link.id}/location`))
            .send({ locationId: location.id });
        expect(mapped.status).toBe(200);

        const enabled = await server()
            .patch(linksUrl(`/${link.id}/enabled`))
            .send({ enabled: true });
        expect(enabled.status).toBe(200);
        expect(enabled.body).toMatchObject({
            locationId: location.id,
            enabled: true,
        });
    });

    it('creates a Petsi location that GET /locations shows straight away', async () => {
        const link = await seedLink('new-site');
        // Prime LocationController's findAll cache
        expect((await server().get('/locations')).status).toBe(200);

        const res = await server().post(
            linksUrl(`/${link.id}/create-location`),
        );
        expect(res.status).toBe(201);
        const { locationId } = res.body as SquareLocationLinkDto;
        expect(locationId).toEqual(expect.any(Number));
        const created = await locationRepo.findOneByOrFail({
            id: locationId!,
        });
        expect(created.businessId).toBe(business.id);

        const list = await server().get('/locations');
        expect(list.status).toBe(200);
        expect(JSON.stringify(list.body)).toContain(`${P} new-site`);
    });

    it('re-syncs an enabled link and returns the import counts', async () => {
        const link = await seedLink('resync', {
            enabled: true,
            locationId: location.id,
        });
        const res = await server().post(linksUrl(`/${link.id}/resync`));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            found: 0,
            pastDue: 0,
            created: 0,
            updated: 0,
            unchanged: 0,
            skipped: 0,
            rejected: 0,
        });
    });

    it('404s for an unknown connection', async () => {
        expect((await server().get(linksUrl('', 9_999_999))).status).toBe(404);
    });

    it('404s for a link id under another connection', async () => {
        const link = await seedLink('wrong-connection');
        const res = await server()
            .patch(linksUrl(`/${link.id}/location`, otherConnection.id))
            .send({ locationId: location.id });
        expect(res.status).toBe(404);
        expect(
            (await linkRepo.findOneByOrFail({ id: link.id })).locationId,
        ).toBeNull();
        expect(
            (await server().get(linksUrl('', otherConnection.id))).body,
        ).toEqual([]);
    });

    const routes = [
        [
            'GET /square/connections/:connectionId/location-links',
            () => server().get(linksUrl()),
        ],
        [
            'PATCH /square/connections/:connectionId/location-links/:id/location',
            () =>
                server()
                    .patch(linksUrl('/1/location'))
                    .send({ locationId: null }),
        ],
        [
            'POST /square/connections/:connectionId/location-links/:id/create-location',
            () => server().post(linksUrl('/1/create-location')),
        ],
        [
            'PATCH /square/connections/:connectionId/location-links/:id/enabled',
            () =>
                server().patch(linksUrl('/1/enabled')).send({ enabled: false }),
        ],
        [
            'PATCH /square/connections/:connectionId/location-links/:id/pickup-rule',
            () =>
                server()
                    .patch(linksUrl('/1/pickup-rule'))
                    .send({ pickupHandling: 'as_is' }),
        ],
        [
            'POST /square/connections/:connectionId/location-links/:id/resync',
            () => server().post(linksUrl('/1/resync')),
        ],
    ] as const;

    describe.each(routes)('%s', (_route, send) => {
        it.each(['admin', 'manager'])(
            'rejects a location %s who is not an owner with 403',
            async (role) => {
                currentUser = {
                    isOwner: false,
                    locations: [{ locationId: location.id, roles: [role] }],
                };
                expect((await send()).status).toBe(403);
            },
        );

        it('rejects an unauthenticated request with 401', async () => {
            currentUser = undefined;
            expect((await send()).status).toBe(401);
        });
    });

    // Last: it uses up the re-sync budget for this app's throttler storage
    it('rate-limits re-sync with 429', async () => {
        const link = await seedLink('throttled', {
            enabled: true,
            locationId: location.id,
        });
        // Earlier re-sync calls in this file share the window, so the limit
        // is reached within limit + 1 calls
        const responses: request.Response[] = [];
        for (let i = 0; i <= SQUARE_RESYNC_THROTTLE.limit; i++) {
            responses.push(await server().post(linksUrl(`/${link.id}/resync`)));
        }
        const statuses = responses.map((res) => res.status);
        expect(
            statuses.filter((status) => status === 200).length,
        ).toBeLessThanOrEqual(SQUARE_RESYNC_THROTTLE.limit);
        expect(statuses.at(-1)).toBe(429);
        expect(responses.at(-1)!.body).toMatchObject({ statusCode: 429 });
    });
});
