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
import { SquareCatalogDto } from '../dto/square-catalog.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareItemHint } from '../entities/square-item-hint.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import { SquareTestUtil } from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';

const P = `t${Date.now()}`;

describe('square catalog controller (access + wiring)', () => {
    let app: INestApplication;
    let hintRepo: Repository<SquareItemHint>;
    let variationRepo: Repository<SquareVariationLink>;
    let modifierRepo: Repository<SquareModifierLink>;
    let tenantRepo: Repository<Tenant>;
    let connectionRepo: Repository<SquareConnection>;
    let testCtx: DatabaseTestContext;

    let tenant: Tenant;
    let business: Business;
    let otherBusiness: Business;
    let location: Location;
    /** In the other business, whose connection isn't the one under test. */
    let otherLocation: Location;
    let connection: SquareConnection;
    let otherConnection: SquareConnection;
    let currentUser: TestUser | undefined;

    const withRoles = (
        roles: string[],
        at: () => Location = () => location,
    ): TestUser => ({
        isOwner: false,
        locations: [{ locationId: at().id, roles }],
    });
    const catalogUrl = (path = '', connectionId = connection.id) =>
        `/square/connections/${connectionId}/catalog${path}`;

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        hintRepo = module.get(getRepositoryToken(SquareItemHint));
        variationRepo = module.get(getRepositoryToken(SquareVariationLink));
        modifierRepo = module.get(getRepositoryToken(SquareModifierLink));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));

        const locationTestUtil = module.get(LocationTestUtil);
        ({
            tenant,
            business,
            locations: [location],
        } = await locationTestUtil.seedLocations(P, undefined, 1));
        ({
            business: otherBusiness,
            locations: [otherLocation],
        } = await locationTestUtil.seedLocations(`${P}-other`, tenant, 1));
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
        // Locations cascade with their tenant
        await tenantRepo.delete(tenant.id);
        await tenantRepo.manager
            .getRepository(Business)
            .delete([business.id, otherBusiness.id]);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        currentUser = withRoles(['manager']);
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function seedItem(): Promise<{
        hint: SquareItemHint;
        link: SquareVariationLink;
    }> {
        const hint = await hintRepo.save({
            connectionId: connection.id,
            squareItemId: `${P}-item`,
            squareItemName: `${P} Pie`,
        });
        const link = await variationRepo.save({
            connectionId: connection.id,
            squareVariationId: `${P}-var`,
            squareItemId: `${P}-item`,
            squareItemName: `${P} Pie`,
            squareVariationName: 'Large',
            squareVersion: '9007199254740993',
        });
        testCtx.addCleanupFunction(async () => {
            await modifierRepo.delete({ connectionId: connection.id });
            await variationRepo.delete({ connectionId: connection.id });
            await hintRepo.delete({ connectionId: connection.id });
        });
        return { hint, link };
    }

    /** A modifier on a list attached to the seeded item. */
    const seedModifier = () =>
        modifierRepo.save({
            connectionId: connection.id,
            squareModifierId: `${P}-mod`,
            squareModifierListId: `${P}-list`,
            squareModifierListName: 'Flavor',
            squareModifierName: 'Lemon',
            squareItemIds: [`${P}-item`],
        });

    const getCatalog = (query: Record<string, string> = {}) =>
        request(app.getHttpServer()).get(catalogUrl()).query(query);

    it('lists items with their variation mappings', async () => {
        const { hint, link } = await seedItem();
        const res = await getCatalog();
        expect(res.status).toBe(200);
        const body = res.body as SquareCatalogDto;
        expect(body.categories).toEqual([]);
        expect(body.items).toEqual([
            {
                id: hint.id,
                squareItemId: `${P}-item`,
                squareItemName: `${P} Pie`,
                squareCategoryId: null,
                isArchived: false,
                isDeleted: false,
                menuItemId: null,
                variations: [
                    {
                        id: link.id,
                        squareVariationId: `${P}-var`,
                        squareVariationName: 'Large',
                        squareVersion: '9007199254740993',
                        isArchived: false,
                        isDeleted: false,
                        enabled: true,
                        menuItemId: null,
                        menuItemSizeId: null,
                        modifierMode: 'none',
                        mappingSource: 'derived',
                        reviewedAt: null,
                    },
                ],
                modifiers: [],
            },
        ]);
    });

    it('lists the modifiers of the lists attached to an item', async () => {
        await seedItem();
        const modifier = await seedModifier();
        const body = (await getCatalog()).body as SquareCatalogDto;
        expect(body.items[0].modifiers).toEqual([
            {
                id: modifier.id,
                squareModifierId: `${P}-mod`,
                squareModifierListId: `${P}-list`,
                squareModifierListName: 'Flavor',
                squareModifierName: 'Lemon',
                squareItemIds: [`${P}-item`],
                isDeleted: false,
                enabled: true,
                kind: 'item',
                menuItemId: null,
                menuItemSizeId: null,
                mappingSource: 'derived',
                reviewedAt: null,
            },
        ]);
    });

    it('rejects an unknown view with 400', async () => {
        expect((await getCatalog({ view: 'deleted' })).status).toBe(400);
    });

    it.each([
        ['an admin at a location', () => withRoles(['admin'])],
        ['a manager at a location', () => withRoles(['manager'])],
        [
            "an admin at the other business's location",
            () => withRoles(['admin'], () => otherLocation),
        ],
        [
            "a manager at the other business's location",
            () => withRoles(['manager'], () => otherLocation),
        ],
        [
            'an owner',
            (): TestUser => ({
                isOwner: true,
                locations: [],
            }),
        ],
    ])('allows %s', async (_who, user) => {
        currentUser = user();
        expect((await getCatalog()).status).toBe(200);
    });

    it('rejects staff with 403', async () => {
        currentUser = withRoles(['staff']);
        expect((await getCatalog()).status).toBe(403);
    });

    describe('mapping routes', () => {
        const overrideVariation = (id: number, body: object) =>
            request(app.getHttpServer())
                .patch(catalogUrl(`/variations/${id}`))
                .send(body);

        it.each([
            ['an admin at a location', 'admin', 200],
            ['a manager at a location', 'manager', 200],
            ['staff', 'staff', 403],
        ])('%s (%s) gets %i', async (_who, role, status) => {
            const { link } = await seedItem();
            currentUser = withRoles([role]);
            expect(
                (await overrideVariation(link.id, { enabled: false })).status,
            ).toBe(status);
            expect(
                (
                    await request(app.getHttpServer())
                        .post(catalogUrl('/review'))
                        .send({ variationLinkIds: [link.id] })
                ).status,
            ).toBe(status === 200 ? 204 : status);
            const modifier = await seedModifier();
            expect(
                (
                    await request(app.getHttpServer())
                        .patch(catalogUrl(`/modifiers/${modifier.id}/mapping`))
                        .send({ kind: 'ignore' })
                ).status,
            ).toBe(status);
            expect(
                (
                    await request(app.getHttpServer())
                        .patch(catalogUrl(`/modifiers/${modifier.id}/enabled`))
                        .send({ enabled: false })
                ).status,
            ).toBe(status);
            expect(
                (
                    await request(app.getHttpServer()).get(
                        catalogUrl('/size-alias-suggestions'),
                    )
                ).status,
            ).toBe(status);
        });

        it('returns a VALIDATION_ERROR tree for container_contents on an unmapped link', async () => {
            const { link } = await seedItem();
            const res = await overrideVariation(link.id, {
                modifierMode: 'container_contents',
            });
            expect(res.status).toBe(400);
            expect(res.body).toMatchObject({
                code: 'VALIDATION_ERROR',
                details: {
                    validationErrors: {
                        id: link.id,
                        errorPayload: [
                            {
                                errorCode: 'INCONSISTENT_STATE',
                                fields: ['modifierMode'],
                            },
                        ],
                    },
                },
            });
        });

        it('returns a VALIDATION_ERROR tree for modifier_is_item on a variation without modifier lists', async () => {
            const { link } = await seedItem();
            const res = await overrideVariation(link.id, {
                modifierMode: 'modifier_is_item',
            });
            expect(res.status).toBe(400);
            expect(res.body).toMatchObject({
                code: 'VALIDATION_ERROR',
                details: {
                    validationErrors: {
                        id: link.id,
                        errorPayload: [
                            {
                                errorCode: 'INCONSISTENT_STATE',
                                fields: ['modifierMode'],
                            },
                        ],
                    },
                },
            });
        });

        it('returns a VALIDATION_ERROR tree for a modifier mapped without a size', async () => {
            await seedItem();
            const modifier = await seedModifier();
            const res = await request(app.getHttpServer())
                .patch(catalogUrl(`/modifiers/${modifier.id}/mapping`))
                .send({ kind: 'item', menuItemId: 9_999_999 });
            expect(res.status).toBe(400);
            expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
        });

        it('rejects an unknown modifier kind with 400 INVALID_REQUEST', async () => {
            await seedItem();
            const modifier = await seedModifier();
            const res = await request(app.getHttpServer())
                .patch(catalogUrl(`/modifiers/${modifier.id}/mapping`))
                .send({ kind: 'everything' });
            expect(res.status).toBe(400);
            expect(res.body).toMatchObject({ code: 'INVALID_REQUEST' });
        });

        it('rejects an unknown modifier mode with 400 INVALID_REQUEST', async () => {
            const { link } = await seedItem();
            const res = await overrideVariation(link.id, {
                modifierMode: 'everything',
            });
            expect(res.status).toBe(400);
            expect(res.body).toMatchObject({ code: 'INVALID_REQUEST' });
        });
    });

    it('404s for an unknown connection', async () => {
        const res = await request(app.getHttpServer()).get(
            catalogUrl('', 9_999_999),
        );
        expect(res.status).toBe(404);
    });

    it('404s for a link id under another connection', async () => {
        const { hint, link } = await seedItem();
        expect(
            (
                await request(app.getHttpServer())
                    .patch(
                        catalogUrl(
                            `/variations/${link.id}`,
                            otherConnection.id,
                        ),
                    )
                    .send({ enabled: false })
            ).status,
        ).toBe(404);
        expect(
            (
                await request(app.getHttpServer())
                    .patch(
                        catalogUrl(
                            `/items/${hint.id}/menu-item`,
                            otherConnection.id,
                        ),
                    )
                    .send({ menuItemId: null })
            ).status,
        ).toBe(404);
        // Untouched under its own connection
        expect(
            (await variationRepo.findOneByOrFail({ id: link.id })).enabled,
        ).toBe(true);
    });

    it('rejects an unauthenticated request with 401', async () => {
        currentUser = undefined;
        expect((await getCatalog()).status).toBe(401);
    });
});
