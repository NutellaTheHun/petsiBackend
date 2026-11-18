import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import { Repository } from 'typeorm';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SquareClientFactory } from '../client/square-client.factory';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { FakeSquareClientFactory } from '../utils/fake-square-client.factory';
import { getSquareTestingModule } from '../utils/square-testing.module';
import { SquareTestUtil } from '../utils/square-test.util';
import { SquareLocationImportService } from './square-location-import.service';
import { SquareLocationLinkService } from './square-location-link.service';
import { SquareLocationSyncService } from './square-location-sync.service';

const P = `t${Date.now()}`;

describe('Square location links', () => {
    let module: TestingModule;
    let fake: FakeSquareClientFactory;
    let linkRepo: Repository<SquareLocationLink>;
    let locationRepo: Repository<Location>;
    let connectionRepo: Repository<SquareConnection>;
    let businessRepo: Repository<Business>;
    let business: Business;
    let otherBusiness: Business;
    let syncService: SquareLocationSyncService;
    let linkService: SquareLocationLinkService;
    let importService: SquareLocationImportService;
    let requestContext: TestRequestContextService;
    let testCtx: DatabaseTestContext;

    let connection: SquareConnection;
    let otherConnection: SquareConnection;
    // Petsi locations: one unique name, two sharing a name (ambiguous)
    let downtown: Location;
    let foreignLocation: Location;
    // Seeded only to give the other locations their (interim) scope
    let anchor: Location;
    let scope: ReturnType<LocationTestUtil['locationScopeOf']>;
    let locationTestUtil: LocationTestUtil;

    beforeAll(async () => {
        module = await getSquareTestingModule();
        fake = module.get(SquareClientFactory);
        linkRepo = module.get(getRepositoryToken(SquareLocationLink));
        locationRepo = module.get(getRepositoryToken(Location));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        businessRepo = module.get(getRepositoryToken(Business));
        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, `${P}-other`);
        syncService = module.get(SquareLocationSyncService);
        linkService = module.get(SquareLocationLinkService);
        importService = module.get(SquareLocationImportService);
        requestContext = module.get(RequestContextService);

        locationTestUtil = module.get(LocationTestUtil);
        ({
            locations: [anchor],
        } = await locationTestUtil.seedLocations(P, undefined, 1, business));
        scope = locationTestUtil.locationScopeOf(anchor);
        downtown = await locationRepo.save({
            ...scope,
            businessId: business.id,
            name: `${P} Downtown`,
        });
        await locationRepo.save([
            { ...scope, businessId: business.id, name: `${P} Twin` },
            {
                ...scope,
                businessId: business.id,
                name: `${P}  twin `,
            },
        ]);
        // Same name as `downtown`, but another business's: never a candidate
        foreignLocation = await locationRepo.save({
            ...scope,
            businessId: otherBusiness.id,
            name: `${P} Downtown`,
        });
        const squareTestUtil = module.get(SquareTestUtil);
        connection = await squareTestUtil.seedConnection(P, business);
        otherConnection = await squareTestUtil.seedConnection(P, otherBusiness);
    });

    afterAll(async () => {
        // Every Square row cascades with its connection
        await connectionRepo.delete([connection.id, otherConnection.id]);
        await locationTestUtil.deleteLocations(P, [anchor]);
        await businessRepo.delete([business.id, otherBusiness.id]);
        await module.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        fake.reset();
        // Enabling runs the initial import; these specs import nothing
        fake.sellerApi.orders.search = () => Promise.resolve({});
        // LocationService (create-location) still needs the interim scope
        requestContext.setContext({ ...scope, userId: 5 });
        testCtx.addCleanupFunction(async () => {
            await linkRepo.delete({ connectionId: connection.id });
        });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    function stubLocations(locations: Square.Location[]) {
        fake.sellerApi.locations.list = () => Promise.resolve({ locations });
    }

    const squareLocation = (
        id: string,
        name: string,
        overrides: Partial<Square.Location> = {},
    ): Square.Location => ({
        id: `${P}-${id}`,
        name,
        status: 'ACTIVE',
        timezone: 'America/New_York',
        ...overrides,
    });

    const findLink = (id: string) =>
        linkRepo.findOneByOrFail({
            connectionId: connection.id,
            squareLocationId: `${P}-${id}`,
        });

    describe('sync', () => {
        it('creates one disabled link per Square location with its Square fields', async () => {
            stubLocations([
                squareLocation('a', `${P} Kiosk`),
                squareLocation('b', `${P} Warehouse`, {
                    status: 'INACTIVE',
                    timezone: 'America/Chicago',
                }),
            ]);
            await syncService.sync(connection);

            const links = await linkRepo.find({
                where: { connectionId: connection.id },
            });
            expect(links).toHaveLength(2);
            expect(await findLink('b')).toMatchObject({
                squareName: `${P} Warehouse`,
                squareStatus: 'INACTIVE',
                timezone: 'America/Chicago',
                enabled: false,
                locationId: null,
            });
            expect(links.every((link) => !link.enabled)).toBe(true);
        });

        it('auto-matches an exact normalized name with exactly one candidate', async () => {
            stubLocations([
                squareLocation('a', `  ${P}   DOWNTOWN `),
                squareLocation('b', `${P} Twin`),
                squareLocation('c', `${P} Downtown East`),
            ]);
            await syncService.sync(connection);

            expect((await findLink('a')).locationId).toBe(downtown.id);
            // Two Petsi locations normalize to the same name: ambiguous
            expect((await findLink('b')).locationId).toBeNull();
            // Not an exact match
            expect((await findLink('c')).locationId).toBeNull();
            expect((await findLink('a')).locationId).not.toBe(
                foreignLocation.id,
            );
        });

        it('refreshes Square fields on re-sync without touching the mapping or enabled', async () => {
            stubLocations([squareLocation('a', `${P} Kiosk`)]);
            await syncService.sync(connection);
            const link = await findLink('a');
            await linkService.setLocation(connection.id, link.id, downtown.id);
            await linkService.setEnabled(connection.id, link.id, true);

            // Renamed in Square to exactly another Petsi location's name
            stubLocations([
                squareLocation('a', `${P} Twin`, {
                    status: 'INACTIVE',
                    timezone: 'America/Denver',
                }),
            ]);
            await syncService.sync(connection);

            expect(await findLink('a')).toMatchObject({
                id: link.id,
                squareName: `${P} Twin`,
                squareStatus: 'INACTIVE',
                timezone: 'America/Denver',
                enabled: true,
                locationId: downtown.id,
            });
        });

        it('writes squareAddress and leaves the pickup rule, override, mapping and enabled alone', async () => {
            stubLocations([
                squareLocation('a', `${P} Chill`, {
                    address: {
                        addressLine1: ' 1 Park St ',
                        locality: 'Somerville',
                        postalCode: '02143',
                    },
                }),
                squareLocation('b', `${P} No Address`),
            ]);
            await syncService.sync(connection);
            const link = await findLink('a');
            expect(link).toMatchObject({
                squareAddress: '1 Park St, Somerville, 02143',
                pickupHandling: 'as_is',
                deliveryAddressOverride: null,
            });
            expect((await findLink('b')).squareAddress).toBeNull();

            await linkService.setLocation(connection.id, link.id, downtown.id);
            await linkService.setEnabled(connection.id, link.id, true);
            await linkService.setPickupRule(connection.id, link.id, {
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: 'Back door, 1 Park St',
            });

            stubLocations([
                squareLocation('a', `${P} Chill`, {
                    address: { addressLine1: '2 Elm St' },
                }),
            ]);
            await syncService.sync(connection);
            expect(await findLink('a')).toMatchObject({
                squareAddress: '2 Elm St',
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: 'Back door, 1 Park St',
                locationId: downtown.id,
                enabled: true,
            });
        });

        it('does not auto-match an existing unmapped link on re-sync', async () => {
            stubLocations([squareLocation('a', `${P} Kiosk`)]);
            await syncService.sync(connection);

            stubLocations([squareLocation('a', `${P} Downtown`)]);
            await syncService.sync(connection);
            expect((await findLink('a')).locationId).toBeNull();
        });

        it('keeps links for locations Square no longer returns', async () => {
            stubLocations([
                squareLocation('a', `${P} Kiosk`),
                squareLocation('b', `${P} Truck`),
            ]);
            await syncService.sync(connection);
            stubLocations([squareLocation('a', `${P} Kiosk`)]);
            await syncService.sync(connection);

            expect(await findLink('b')).toMatchObject({
                squareName: `${P} Truck`,
            });
        });
    });

    describe('owner actions', () => {
        let linkA: SquareLocationLink;
        let linkB: SquareLocationLink;

        beforeEach(async () => {
            stubLocations([
                squareLocation('a', `${P} Kiosk`),
                squareLocation('b', `${P} Truck`),
            ]);
            await syncService.sync(connection);
            linkA = await findLink('a');
            linkB = await findLink('b');
        });

        it("lists only the connection's links", async () => {
            const links = await linkService.findAll(connection.id);
            expect(links.map((link) => link.id).sort()).toEqual(
                [linkA.id, linkB.id].sort(),
            );
            expect(await linkService.findAll(otherConnection.id)).toEqual([]);
        });

        it('404s on an unknown connection', async () => {
            await expect(linkService.findAll(9_999_999)).rejects.toBeInstanceOf(
                NotFoundException,
            );
        });

        it('maps two Square locations to the same Petsi location', async () => {
            await linkService.setLocation(connection.id, linkA.id, downtown.id);
            await linkService.setLocation(connection.id, linkB.id, downtown.id);

            expect((await findLink('a')).locationId).toBe(downtown.id);
            expect((await findLink('b')).locationId).toBe(downtown.id);
        });

        it("rejects mapping to another business's location", async () => {
            const err: unknown = await linkService
                .setLocation(connection.id, linkA.id, foreignLocation.id)
                .catch((e: unknown) => e);
            expect(err).toBeInstanceOf(ValidationException);
            expect((err as ValidationException).errors).toMatchObject({
                errorPayload: [
                    {
                        errorCode: 'REFERENCE_NOT_FOUND',
                        fields: ['locationId'],
                    },
                ],
            });
            expect((await findLink('a')).locationId).toBeNull();
        });

        it('404s on a link under another connection', async () => {
            await expect(
                linkService.setEnabled(otherConnection.id, linkA.id, false),
            ).rejects.toBeInstanceOf(NotFoundException);
        });

        it('rejects enabling an unmapped link with a validation error', async () => {
            const importSpy = jest.spyOn(importService, 'importLocation');
            try {
                const err: unknown = await linkService
                    .setEnabled(connection.id, linkA.id, true)
                    .catch((e: unknown) => e);
                expect(err).toBeInstanceOf(ValidationException);
                expect((err as ValidationException).errors).toMatchObject({
                    errorPayload: [
                        {
                            errorCode: 'MISSING_PROPERTY',
                            fields: ['locationId'],
                        },
                    ],
                });
                expect((await findLink('a')).enabled).toBe(false);
                expect(importSpy).not.toHaveBeenCalled();
            } finally {
                importSpy.mockRestore();
            }
        });

        it('enables a mapped link and runs the import hook once', async () => {
            const importSpy = jest.spyOn(importService, 'importLocation');
            try {
                await linkService.setLocation(
                    connection.id,
                    linkA.id,
                    downtown.id,
                );
                const enabled = await linkService.setEnabled(
                    connection.id,
                    linkA.id,
                    true,
                );
                expect(enabled.enabled).toBe(true);
                // Already enabled: no second import
                await linkService.setEnabled(connection.id, linkA.id, true);
                expect(importSpy).toHaveBeenCalledTimes(1);
                expect(importSpy).toHaveBeenCalledWith(
                    expect.objectContaining({ id: linkA.id, enabled: true }),
                    5,
                );

                await linkService.setEnabled(connection.id, linkA.id, false);
                expect((await findLink('a')).enabled).toBe(false);
                expect(importSpy).toHaveBeenCalledTimes(1);
            } finally {
                importSpy.mockRestore();
            }
        });

        it('unmapping an enabled link also disables it', async () => {
            await linkService.setLocation(connection.id, linkA.id, downtown.id);
            await linkService.setEnabled(connection.id, linkA.id, true);

            const unmapped = await linkService.setLocation(
                connection.id,
                linkA.id,
                null,
            );
            expect(unmapped).toMatchObject({
                locationId: null,
                enabled: false,
            });
        });

        it("creates a Petsi location in the connection's business and maps the link", async () => {
            const result = await linkService.createLocation(
                connection.id,
                linkB.id,
            );
            expect(result.locationId).not.toBeNull();
            const created = await locationRepo.findOneByOrFail({
                id: result.locationId!,
            });
            expect(created).toMatchObject({
                ...scope,
                businessId: business.id,
                name: `${P} Truck`,
            });
            expect((await findLink('b')).locationId).toBe(created.id);
        });

        it("creates the location in the other connection's business for its link", async () => {
            stubLocations([squareLocation('other-site', `${P} Other Site`)]);
            await syncService.sync(otherConnection);
            const otherLink = await linkRepo.findOneByOrFail({
                connectionId: otherConnection.id,
                squareLocationId: `${P}-other-site`,
            });
            testCtx.addCleanupFunction(async () => {
                await linkRepo.delete({ connectionId: otherConnection.id });
            });

            const result = await linkService.createLocation(
                otherConnection.id,
                otherLink.id,
            );
            const created = await locationRepo.findOneByOrFail({
                id: result.locationId!,
            });
            expect(created).toMatchObject({
                businessId: otherBusiness.id,
                name: `${P} Other Site`,
            });
        });

        it('unmaps a link when its Petsi location is deleted', async () => {
            const result = await linkService.createLocation(
                connection.id,
                linkB.id,
            );
            await locationRepo.delete(result.locationId!);
            expect((await findLink('b')).locationId).toBeNull();
        });
    });

    describe('pickup rule', () => {
        const ADDRESS = { addressLine1: '1 Park St', locality: 'Somerville' };

        async function syncLink(
            id: string,
            address?: Square.Address,
        ): Promise<SquareLocationLink> {
            stubLocations([squareLocation(id, `${P} ${id}`, { address })]);
            await syncService.sync(connection);
            return findLink(id);
        }

        async function expectMissingAddress(promise: Promise<unknown>) {
            const err: unknown = await promise.catch((e: unknown) => e);
            expect(err).toBeInstanceOf(ValidationException);
            expect((err as ValidationException).errors).toMatchObject({
                errorPayload: [
                    {
                        errorCode: 'MISSING_PROPERTY',
                        fields: ['deliveryAddressOverride'],
                    },
                ],
            });
        }

        it('rejects deliver_to_spot with no override and no synced address', async () => {
            const link = await syncLink('no-address');
            await expectMissingAddress(
                linkService.setPickupRule(connection.id, link.id, {
                    pickupHandling: 'deliver_to_spot',
                }),
            );
            // A blank override counts as none
            await expectMissingAddress(
                linkService.setPickupRule(connection.id, link.id, {
                    pickupHandling: 'deliver_to_spot',
                    deliveryAddressOverride: '   ',
                }),
            );
            expect((await findLink('no-address')).pickupHandling).toBe('as_is');
        });

        it('rejects clearing the override under deliver_to_spot with no synced address', async () => {
            const link = await syncLink('clear-override');
            await linkService.setPickupRule(connection.id, link.id, {
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: '9 Spot Rd',
            });
            await expectMissingAddress(
                linkService.setPickupRule(connection.id, link.id, {
                    deliveryAddressOverride: null,
                }),
            );
            expect(await findLink('clear-override')).toMatchObject({
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: '9 Spot Rd',
            });
        });

        it('accepts deliver_to_spot with an override', async () => {
            const link = await syncLink('override');
            const result = await linkService.setPickupRule(
                connection.id,
                link.id,
                {
                    pickupHandling: 'deliver_to_spot',
                    deliveryAddressOverride: ' 9 Spot Rd ',
                },
            );
            expect(result.link).toMatchObject({
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: '9 Spot Rd',
            });
        });

        it('accepts deliver_to_spot with a synced address, and clearing the override then', async () => {
            const link = await syncLink('synced', ADDRESS);
            await linkService.setPickupRule(connection.id, link.id, {
                pickupHandling: 'deliver_to_spot',
            });
            await linkService.setPickupRule(connection.id, link.id, {
                deliveryAddressOverride: '9 Spot Rd',
            });
            const cleared = await linkService.setPickupRule(
                connection.id,
                link.id,
                { deliveryAddressOverride: null },
            );
            expect(cleared.link).toMatchObject({
                squareAddress: '1 Park St, Somerville',
                pickupHandling: 'deliver_to_spot',
                deliveryAddressOverride: null,
            });
        });

        it('allows clearing the override under as_is with no address', async () => {
            const link = await syncLink('as-is');
            await linkService.setPickupRule(connection.id, link.id, {
                deliveryAddressOverride: '9 Spot Rd',
            });
            const result = await linkService.setPickupRule(
                connection.id,
                link.id,
                { deliveryAddressOverride: null },
            );
            expect(result.link.deliveryAddressOverride).toBeNull();
        });

        it('enabling does not check the rule', async () => {
            const link = await syncLink('enable', ADDRESS);
            await linkService.setPickupRule(connection.id, link.id, {
                pickupHandling: 'deliver_to_spot',
            });
            // The synced address goes away; the rule stays and enabling works
            stubLocations([squareLocation('enable', `${P} enable`)]);
            await syncService.sync(connection);
            await linkService.setLocation(connection.id, link.id, downtown.id);
            const enabled = await linkService.setEnabled(
                connection.id,
                link.id,
                true,
            );
            expect(enabled).toMatchObject({
                enabled: true,
                pickupHandling: 'deliver_to_spot',
                squareAddress: null,
            });
        });

        it('warns when the rule changes on an enabled link, not on a disabled one', async () => {
            const link = await syncLink('warn', ADDRESS);
            const disabled = await linkService.setPickupRule(
                connection.id,
                link.id,
                { pickupHandling: 'deliver_to_spot' },
            );
            expect(disabled.warnings).toEqual([]);

            await linkService.setLocation(connection.id, link.id, downtown.id);
            await linkService.setEnabled(connection.id, link.id, true);
            const changed = await linkService.setPickupRule(
                connection.id,
                link.id,
                { pickupHandling: 'as_is' },
            );
            expect(changed.warnings).toEqual(['pickup_rule_new_orders_only']);
            expect((await findLink('warn')).pickupHandling).toBe('as_is');

            // Same value again: nothing changes, no warning
            const same = await linkService.setPickupRule(
                connection.id,
                link.id,
                { pickupHandling: 'as_is' },
            );
            expect(same.warnings).toEqual([]);

            // A new destination under deliver_to_spot also only affects new orders
            await linkService.setPickupRule(connection.id, link.id, {
                pickupHandling: 'deliver_to_spot',
            });
            const moved = await linkService.setPickupRule(
                connection.id,
                link.id,
                { deliveryAddressOverride: '9 Spot Rd' },
            );
            expect(moved.warnings).toEqual(['pickup_rule_new_orders_only']);
        });

        it('404s on a link under another connection', async () => {
            const link = await syncLink('wrong-connection');
            await expect(
                linkService.setPickupRule(otherConnection.id, link.id, {
                    pickupHandling: 'as_is',
                }),
            ).rejects.toBeInstanceOf(NotFoundException);
        });
    });
});
