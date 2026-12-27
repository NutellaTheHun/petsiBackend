import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Square } from 'square';
import { Repository } from 'typeorm';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SquareClientFactory } from '../client/square-client.factory';
import { SquareReauthRequiredException } from '../client/square-error-boundary';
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
    let connectionRepo: Repository<SquareConnection>;
    let syncService: SquareLocationSyncService;
    let linkService: SquareLocationLinkService;
    let importService: SquareLocationImportService;
    let requestContext: TestRequestContextService;
    let testCtx: DatabaseTestContext;

    let connection: SquareConnection;
    let otherConnection: SquareConnection;

    beforeAll(async () => {
        module = await getSquareTestingModule();
        fake = module.get(SquareClientFactory);
        linkRepo = module.get(getRepositoryToken(SquareLocationLink));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        syncService = module.get(SquareLocationSyncService);
        linkService = module.get(SquareLocationLinkService);
        importService = module.get(SquareLocationImportService);
        requestContext = module.get(RequestContextService);

        const squareTestUtil = module.get(SquareTestUtil);
        connection = await squareTestUtil.seedConnection(P);
        otherConnection = await squareTestUtil.seedConnection(P);
    });

    afterAll(async () => {
        // Every Square row cascades with its connection
        await connectionRepo.delete([connection.id, otherConnection.id]);
        await module.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        fake.reset();
        // Enabling runs the initial import; these specs import nothing
        fake.sellerApi.orders.search = () => Promise.resolve({});
        requestContext.setContext({ userId: 5 });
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
            });
            expect(links.every((link) => !link.enabled)).toBe(true);
        });

        it('refreshes Square fields on re-sync without touching enabled', async () => {
            stubLocations([squareLocation('a', `${P} Kiosk`)]);
            await syncService.sync(connection);
            const link = await findLink('a');
            await linkService.setEnabled(connection.id, link.id, true);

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
            });
        });

        it('writes squareAddress and leaves the pickup rule, override and enabled alone', async () => {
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
                enabled: true,
            });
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

    describe('admin actions', () => {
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

        it('404s on a link under another connection', async () => {
            await expect(
                linkService.setEnabled(otherConnection.id, linkA.id, false),
            ).rejects.toBeInstanceOf(NotFoundException);
        });

        it('enables a link and runs the import hook once', async () => {
            const importSpy = jest.spyOn(importService, 'importLocation');
            try {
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

        it('refuses to enable while the connection needs reauth, leaving it disabled', async () => {
            await connectionRepo.update(connection.id, {
                status: 'needs_reauth',
            });
            testCtx.addCleanupFunction(async () => {
                await connectionRepo.update(connection.id, {
                    status: 'connected',
                });
            });

            await expect(
                linkService.setEnabled(connection.id, linkB.id, true),
            ).rejects.toBeInstanceOf(SquareReauthRequiredException);
            expect((await findLink('b')).enabled).toBe(false);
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
