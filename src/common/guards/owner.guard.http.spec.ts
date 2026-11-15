import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { LoggerModule } from 'nestjs-pino';
import * as request from 'supertest';
import { ROLE_ADMIN } from '../../modules/roles/utils/constants';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { createHttpTestApp } from '../../test/http-test-app';
import { TestRequestContextService } from '../../test/mocks/test-request-context.service';
import { TestUser } from '../../test/test-user-guard';
import { Roles } from '../decorators/PublicRole';
import { OwnerGuard } from './owner.guard';

/**
 * Owner access through the real global guards, without a database: an
 * `OwnerGuard` route, and a `@Roles` route the owner reaches with no
 * per-location assignments.
 */
@Controller('owner-probe')
class OwnerProbeController {
    @UseGuards(OwnerGuard)
    @Get('owner-only')
    ownerOnly() {
        return { ok: true };
    }

    @Roles(ROLE_ADMIN)
    @Get('admin-role')
    adminRole() {
        return { ok: true };
    }
}

async function compileProbeModule(): Promise<TestingModule> {
    return Test.createTestingModule({
        imports: [
            LoggerModule.forRoot({
                pinoHttp: {
                    level: 'warn',
                    transport: { target: 'pino-pretty' },
                },
            }),
        ],
        controllers: [OwnerProbeController],
        providers: [
            OwnerGuard,
            {
                provide: RequestContextService,
                useClass: TestRequestContextService,
            },
        ],
    }).compile();
}

describe('OwnerGuard (HTTP)', () => {
    let app: INestApplication;
    let currentUser: TestUser | undefined;

    const owner = (): TestUser => ({
        tenantId: 1,
        isOwner: true,
        locations: [],
    });
    const locationAdmin = (): TestUser => ({
        tenantId: 1,
        isOwner: false,
        locations: [{ locationId: 1, roles: [ROLE_ADMIN] }],
    });

    beforeAll(async () => {
        ({ app } = await createHttpTestApp(await compileProbeModule(), {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await app.close();
    });

    beforeEach(() => {
        currentUser = undefined;
    });

    describe('an OwnerGuard route', () => {
        it('lets the owner through', async () => {
            currentUser = owner();
            await request(app.getHttpServer())
                .get('/owner-probe/owner-only')
                .expect(200);
        });

        it('rejects a location admin who is not an owner with 403', async () => {
            currentUser = locationAdmin();
            await request(app.getHttpServer())
                .get('/owner-probe/owner-only')
                .expect(403);
        });

        it('rejects an unauthenticated request with 401', async () => {
            await request(app.getHttpServer())
                .get('/owner-probe/owner-only')
                .expect(401);
        });
    });

    describe('a @Roles route', () => {
        it('lets the owner through with no location assignments', async () => {
            currentUser = owner();
            await request(app.getHttpServer())
                .get('/owner-probe/admin-role')
                .expect(200);
        });

        it('rejects a non-owner with no location assignments with 403', async () => {
            currentUser = { tenantId: 1, isOwner: false, locations: [] };
            await request(app.getHttpServer())
                .get('/owner-probe/admin-role')
                .expect(403);
        });
    });
});
