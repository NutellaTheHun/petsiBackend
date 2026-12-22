import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import {
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_STAFF,
} from '../../roles/utils/constants';
import { SquareOrderIssueDto } from '../dto/square-order-issue.dto';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareTestUtil } from '../utils/square-test.util';
import { getSquareTestingModule } from '../utils/square-testing.module';

const P = `t${Date.now()}`;

/** Roles are still carried per location until roles move onto the user. */
const withRole = (role: string): TestUser => ({
    isOwner: false,
    locations: [{ locationId: 1, roles: [role] }],
});

/**
 * Access and wiring for the order-issue routes: an admin or manager. Retry
 * and ingest behaviour are covered by `square-order-issue.service.spec.ts`.
 */
describe('square order issue controller (access + wiring)', () => {
    let app: INestApplication;
    let issueRepo: Repository<SquareOrderIssue>;
    let connectionRepo: Repository<SquareConnection>;
    let testCtx: DatabaseTestContext;

    let connection: SquareConnection;
    let currentUser: TestUser | undefined;

    beforeAll(async () => {
        const module: TestingModule = await getSquareTestingModule();
        issueRepo = module.get(getRepositoryToken(SquareOrderIssue));
        connectionRepo = module.get(getRepositoryToken(SquareConnection));
        connection = await module.get(SquareTestUtil).seedConnection(P);

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        // Every Square row cascades with its connection
        await connectionRepo.delete(connection.id);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        currentUser = withRole(ROLE_MANAGER);
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function seedIssue(): Promise<SquareOrderIssue> {
        const issue = await issueRepo.save({
            connectionId: connection.id,
            squareLocationId: `${P}-sq-loc`,
            squareOrderId: `${P}-order`,
            squareVersion: '9007199254740993',
            reason: 'validation_failed',
            detail: {
                validationErrors: {
                    errorPayload: [
                        {
                            errorCode: 'MISSING_PROPERTY',
                            fields: ['recipient'],
                        },
                    ],
                },
            },
            lastAttemptAt: new Date('2026-10-29T12:00:00Z'),
        });
        testCtx.addCleanupFunction(async () => {
            await issueRepo.delete({ connectionId: connection.id });
        });
        return issue;
    }

    const list = () => request(app.getHttpServer()).get('/square/order-issues');
    const dismiss = (id: number) =>
        request(app.getHttpServer()).post(`/square/order-issues/${id}/dismiss`);
    const retry = (id: number) =>
        request(app.getHttpServer()).post(`/square/order-issues/${id}/retry`);

    it('lists open issues for a manager', async () => {
        const issue = await seedIssue();
        const res = await list();
        expect(res.status).toBe(200);
        const ours = (res.body as SquareOrderIssueDto[]).filter(
            (i) => i.id === issue.id,
        );
        expect(ours).toEqual([
            {
                id: issue.id,
                squareOrderId: `${P}-order`,
                squareLocationId: `${P}-sq-loc`,
                orderId: null,
                squareVersion: '9007199254740993',
                reason: 'validation_failed',
                detail: issue.detail,
                status: 'open',
                lastAttemptAt: '2026-10-29T12:00:00.000Z',
                createdAt: issue.createdAt.toISOString(),
            },
        ]);
    });

    it('lets an admin through', async () => {
        currentUser = withRole(ROLE_ADMIN);
        expect((await list()).status).toBe(200);
    });

    it('rejects staff with 403', async () => {
        const issue = await seedIssue();
        currentUser = withRole(ROLE_STAFF);
        expect((await list()).status).toBe(403);
        expect((await dismiss(issue.id)).status).toBe(403);
        expect((await retry(issue.id)).status).toBe(403);
        expect((await issueRepo.findOneByOrFail({ id: issue.id })).status).toBe(
            'open',
        );
    });

    it('rejects an unauthenticated caller with 401', async () => {
        currentUser = undefined;
        expect((await list()).status).toBe(401);
    });

    it('dismisses an issue for a manager, and 404s an unknown id', async () => {
        const issue = await seedIssue();

        expect((await dismiss(9_999_999)).status).toBe(404);
        const res = await dismiss(issue.id);
        expect(res.status).toBe(200);
        expect((res.body as SquareOrderIssueDto).status).toBe('dismissed');
    });

    it('does not route the removed connection-scoped issue endpoints', async () => {
        currentUser = withRole(ROLE_ADMIN);
        const issue = await seedIssue();
        const base = `/square/connections/${connection.id}/order-issues`;

        expect((await request(app.getHttpServer()).get(base)).status).toBe(404);
        expect(
            (
                await request(app.getHttpServer()).post(
                    `${base}/${issue.id}/retry`,
                )
            ).status,
        ).toBe(404);
        expect(
            (
                await request(app.getHttpServer()).post(
                    `${base}/${issue.id}/dismiss`,
                )
            ).status,
        ).toBe(404);
    });

    it('rejects an unknown status filter with 400', async () => {
        const res = await list().query({ status: 'closed' });
        expect(res.status).toBe(400);
    });
});
