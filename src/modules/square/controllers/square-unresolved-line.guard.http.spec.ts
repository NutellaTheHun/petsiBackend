import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';
import { SquareAttentionDto } from '../dto/square-attention.dto';
import {
    SquareUnresolvedLineDto,
    SquareUnresolvedLineGroupDto,
} from '../dto/square-unresolved-line.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareUnresolvedLine } from '../entities/square-unresolved-line.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import { SquareTestUtil } from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';

const P = `t${Date.now()}`;

/** Roles are still carried per location until roles move onto the user. */
const withRole = (role: string): TestUser => ({
    isOwner: false,
    locations: [{ locationId: 1, roles: [role] }],
});

/**
 * Access and wiring for the resolution routes (an admin or manager) and the
 * attention counts (any signed-in user). Conversion behaviour is covered by
 * `square-line-conversion.service.spec.ts`.
 */
describe('square unresolved line + attention controllers (access + wiring)', () => {
    let app: INestApplication;
    let lineRepo: Repository<SquareUnresolvedLine>;
    let issueRepo: Repository<SquareOrderIssue>;
    let variationRepo: Repository<SquareVariationLink>;
    let modifierRepo: Repository<SquareModifierLink>;
    let connectionRepo: Repository<SquareConnection>;
    let testCtx: DatabaseTestContext;

    let connection: SquareConnection;
    let otherConnection: SquareConnection;
    let currentUser: TestUser | undefined;

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        lineRepo = module.get(getRepositoryToken(SquareUnresolvedLine));
        issueRepo = module.get(getRepositoryToken(SquareOrderIssue));
        variationRepo = module.get(getRepositoryToken(SquareVariationLink));
        modifierRepo = module.get(getRepositoryToken(SquareModifierLink));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));

        connection = await module.get(SquareTestUtil).seedConnection(P);
        otherConnection = await module.get(SquareTestUtil).seedConnection(P);

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        // Every Square row cascades with its connection
        await connectionRepo.delete([connection.id, otherConnection.id]);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        currentUser = withRole(ROLE_MANAGER);
        testCtx.addCleanupFunction(async () => {
            for (const connectionId of [connection.id, otherConnection.id]) {
                await lineRepo.delete({ connectionId });
                await issueRepo.delete({ connectionId });
                await modifierRepo.delete({ connectionId });
                await variationRepo.delete({ connectionId });
            }
        });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    let lineSeq = 0;
    const seedLine = (overrides: Partial<SquareUnresolvedLine> = {}) =>
        lineRepo.save(
            lineRepo.create({
                connectionId: connection.id,
                orderId: null,
                squareOrderId: `${P}-order-${++lineSeq}`,
                squareLineUid: 'l-1',
                squareVariationId: `${P}-var`,
                squareItemName: 'Apple Pie',
                squareVariationName: 'Large',
                squareModifiers: [],
                reason: 'unmapped_variation',
                quantity: 1,
                note: null,
                ...overrides,
            }),
        );

    let issueSeq = 0;
    const seedIssue = (
        status: SquareOrderIssue['status'],
        connectionId = connection.id,
    ) =>
        issueRepo.save({
            connectionId,
            squareLocationId: `${P}-sq-loc`,
            squareOrderId: `${P}-issue-order-${++issueSeq}`,
            squareVersion: '1',
            reason: 'validation_failed',
            detail: null,
            status,
            lastAttemptAt: new Date(),
        });

    describe('resolution routes', () => {
        const base = '/square/unresolved-lines';

        it('lists pending lines for a manager, grouped by variation', async () => {
            const line = await seedLine();
            await seedLine({ status: 'dismissed' });

            const res = await request(app.getHttpServer()).get(base);

            expect(res.status).toBe(200);
            const groups = (res.body as SquareUnresolvedLineGroupDto[]).filter(
                (g) => g.key === `unmapped_variation:${P}-var`,
            );
            expect(groups).toHaveLength(1);
            expect(groups[0]).toMatchObject({
                variationLinkId: null,
                lines: [{ id: line.id, status: 'pending' }],
            });
        });

        it('lets an admin through', async () => {
            currentUser = withRole(ROLE_ADMIN);
            expect((await request(app.getHttpServer()).get(base)).status).toBe(
                200,
            );
        });

        it('rejects staff with 403', async () => {
            const line = await seedLine();
            currentUser = withRole(ROLE_STAFF);
            const server = app.getHttpServer() as App;
            expect((await request(server).get(base)).status).toBe(403);
            for (const action of ['dismiss', 'retry', 'disable-variation']) {
                expect(
                    (await request(server).post(`${base}/${line.id}/${action}`))
                        .status,
                ).toBe(403);
            }
            expect(
                (
                    await request(server)
                        .post(`${base}/${line.id}/map`)
                        .send({ menuItemId: 1, menuItemSizeId: 1 })
                ).status,
            ).toBe(403);
            expect(
                (await lineRepo.findOneByOrFail({ id: line.id })).status,
            ).toBe('pending');
        });

        it('rejects an unauthenticated caller with 401', async () => {
            currentUser = undefined;
            expect((await request(app.getHttpServer()).get(base)).status).toBe(
                401,
            );
        });

        it('dismisses a line for a manager, and 404s an unknown id', async () => {
            const line = await seedLine();
            const server = app.getHttpServer() as App;

            expect(
                (await request(server).post(`${base}/9999999/dismiss`)).status,
            ).toBe(404);
            const res = await request(server).post(
                `${base}/${line.id}/dismiss`,
            );
            expect(res.status).toBe(200);
            expect((res.body as SquareUnresolvedLineDto).status).toBe(
                'dismissed',
            );
        });

        it('rejects a malformed ad-hoc mapping with 400', async () => {
            const line = await seedLine({
                reason: 'ad_hoc',
                squareVariationId: null,
            });
            const res = await request(app.getHttpServer())
                .post(`${base}/${line.id}/map`)
                .send({ menuItemId: 'pie' });
            expect(res.status).toBe(400);
        });
    });

    describe('attention counts', () => {
        const attention = async () => {
            const res = await request(app.getHttpServer()).get(
                '/square/attention',
            );
            expect(res.status).toBe(200);
            return res.body as SquareAttentionDto;
        };

        async function seedAttention(): Promise<void> {
            await seedLine();
            await seedLine();
            await seedLine({ status: 'dismissed' });
            await seedIssue('open');
            await seedIssue('resolved');
            await seedIssue('open', otherConnection.id);

            const variation = (
                id: string,
                fields: Partial<SquareVariationLink>,
            ) =>
                variationRepo.create({
                    connectionId: connection.id,
                    squareVariationId: `${P}-${id}`,
                    squareItemId: `${P}-item`,
                    squareItemName: 'Item',
                    squareVariationName: id,
                    menuItemId: null,
                    menuItemSizeId: null,
                    reviewedAt: new Date(),
                    ...fields,
                });
            await variationRepo.save([
                // Unmapped and unreviewed
                variation('unmapped', { reviewedAt: null }),
                // Disabled, or products come from modifiers: not unmapped
                variation('disabled', { enabled: false }),
                variation('by-modifier', { modifierMode: 'modifier_is_item' }),
                // Hidden from the mapping view
                variation('archived', { isArchived: true, reviewedAt: null }),
            ]);

            const modifier = (
                id: string,
                fields: Partial<SquareModifierLink>,
            ) =>
                modifierRepo.create({
                    connectionId: connection.id,
                    squareModifierId: `${P}-${id}`,
                    squareModifierListId: `${P}-list`,
                    squareModifierListName: 'Flavor',
                    squareModifierName: id,
                    menuItemId: null,
                    menuItemSizeId: null,
                    reviewedAt: new Date(),
                    ...fields,
                });
            await modifierRepo.save([
                modifier('unmapped', { reviewedAt: null }),
                modifier('ignored', { kind: 'ignore' }),
                modifier('deleted', { isDeleted: true, reviewedAt: null }),
            ]);

            // The other connection: its own counts
            await variationRepo.save(
                variationRepo.create({
                    connectionId: otherConnection.id,
                    squareVariationId: `${P}-other-unmapped`,
                    squareItemId: `${P}-other-item`,
                    squareItemName: 'Item',
                    squareVariationName: 'unmapped',
                    menuItemId: null,
                    menuItemSizeId: null,
                    reviewedAt: new Date(),
                }),
            );
        }

        const connectionsOf = (body: SquareAttentionDto) =>
            body.connections.filter((c) =>
                [connection.id, otherConnection.id].includes(c.connectionId),
            );

        it('counts pending lines, open issues and links per connection, for staff with no role required', async () => {
            currentUser = withRole(ROLE_STAFF);
            // The line and issue counts cover every connection, so compare
            // against the counts before seeding
            const before = await attention();
            await seedAttention();

            const body = await attention();

            expect(body.pendingLines - before.pendingLines).toBe(2);
            expect(body.openIssues - before.openIssues).toBe(2);
            expect(connectionsOf(body)).toEqual([
                {
                    connectionId: connection.id,
                    unmappedLinks: { variations: 1, modifiers: 1 },
                    unreviewedLinks: { variations: 1, modifiers: 1 },
                },
                {
                    connectionId: otherConnection.id,
                    unmappedLinks: { variations: 1, modifiers: 0 },
                    unreviewedLinks: { variations: 0, modifiers: 0 },
                },
            ]);
        });

        it('rejects an unauthenticated caller with 401', async () => {
            currentUser = undefined;
            expect(
                (await request(app.getHttpServer()).get('/square/attention'))
                    .status,
            ).toBe(401);
        });
    });
});
