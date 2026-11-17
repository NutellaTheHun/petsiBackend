import { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { seedLocation } from '../../locations/utils/location-test.util';
import { ROLE_ADMIN, ROLE_STAFF } from '../../roles/utils/constants';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { ReportDefinition } from '../entities/report-definition.entity';
import { getReportsExecutionTestingModule } from '../reports-testing.module';

const P = `t${Date.now()}`;

/**
 * Report-run authorization through the real global guards: a location scope
 * is checked by `RoleGuard` (`@LocationScope` on `params.locationId`), a
 * business scope and an unscoped run by `ReportExecutionService`. Rows and
 * management visibility are covered by `report-execution.service.spec.ts`.
 */
describe('report execution (HTTP scope authorization)', () => {
    let app: INestApplication;
    let tenantRepo: Repository<Tenant>;
    let businessRepo: Repository<Business>;
    let locationRepo: Repository<Location>;
    let definitionRepo: Repository<ReportDefinition>;

    let tenant: Tenant;
    let businessA: Business;
    let businessB: Business;
    let locA: Location;
    let locB: Location;
    let definition: ReportDefinition;
    let currentUser: TestUser | undefined;

    const userAt = (locationId: number, roles: string[]): TestUser => ({
        tenantId: tenant.id,
        isOwner: false,
        locations: [{ locationId, roles }],
    });

    beforeAll(async () => {
        const module = await getReportsExecutionTestingModule();
        tenantRepo = module.get(getRepositoryToken(Tenant));
        businessRepo = module.get(getRepositoryToken(Business));
        locationRepo = module.get(getRepositoryToken(Location));
        definitionRepo = module.get(getRepositoryToken(ReportDefinition));

        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-subdomain`,
        });
        businessA = await seedBusiness(businessRepo, P, 'business-a');
        businessB = await seedBusiness(businessRepo, P, 'business-b');
        locA = await seedLocation(locationRepo, P, businessA, tenant, 'a');
        locB = await seedLocation(locationRepo, P, businessB, tenant, 'b');
        definition = await definitionRepo.save({
            name: `${P}-staff-report`,
            visibility: 'staff',
            showHeader: true,
            params: [],
            sections: [{ type: 'text', order: 1, title: 'T', content: 'c' }],
            tenantId: tenant.id,
        });

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await definitionRepo.delete(definition.id);
        await locationRepo.delete([locA.id, locB.id]);
        await businessRepo.delete([businessA.id, businessB.id]);
        await tenantRepo.delete(tenant.id);
        await app.close();
    });

    beforeEach(() => {
        currentUser = undefined;
    });

    const run = (params: Record<string, unknown>) =>
        request(app.getHttpServer())
            .post(`/reports/definitions/${definition.id}/execute`)
            .send({ params });

    it('rejects a business scope without a role in that business with 403', async () => {
        currentUser = userAt(locB.id, [ROLE_ADMIN]);
        expect((await run({ businessId: businessA.id })).status).toBe(403);
    });

    it('rejects an unscoped run by a non-owner with 403', async () => {
        currentUser = userAt(locA.id, [ROLE_ADMIN]);
        expect((await run({})).status).toBe(403);
    });

    it('rejects a location scope at an unassigned location with 403', async () => {
        currentUser = userAt(locB.id, [ROLE_STAFF]);
        expect((await run({ locationId: locA.id })).status).toBe(403);
    });

    it('runs a location or business scope for a caller assigned in it', async () => {
        currentUser = userAt(locA.id, [ROLE_STAFF]);
        expect((await run({ locationId: locA.id })).status).toBe(200);
        expect((await run({ businessId: businessA.id })).status).toBe(200);
    });

    it('runs an unscoped report for the owner', async () => {
        currentUser = { tenantId: tenant.id, isOwner: true, locations: [] };
        expect((await run({})).status).toBe(200);
    });
});
