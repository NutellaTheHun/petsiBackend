import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { ErrorResponseDto } from '../../../common/exceptions/error-response.dto';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { Location } from '../entities/location.entity';
import { LocationTestUtil } from '../utils/location-test.util';
import { getLocationsTestingModule } from '../utils/locations-testing.module';

const P = `t${Date.now()}`;

describe('location controller (HTTP)', () => {
    let app: INestApplication;
    let locationRepo: Repository<Location>;
    let tenantRepo: Repository<Tenant>;
    let businessRepo: Repository<Business>;

    let tenant: Tenant;
    let business: Business;
    let locations: Location[];
    let currentUser: TestUser | undefined;

    const owner = (): TestUser => ({
        tenantId: tenant.id,
        isOwner: true,
        locations: [],
    });
    // Admin at a location of the same business, but not the owner.
    const locationAdmin = (): TestUser => ({
        tenantId: tenant.id,
        isOwner: false,
        locations: [{ locationId: locations[0].id, roles: [ROLE_ADMIN] }],
    });

    beforeAll(async () => {
        const module: TestingModule = await getLocationsTestingModule();
        locationRepo = module.get(getRepositoryToken(Location));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        businessRepo = module.get(getRepositoryToken(Business));

        ({ tenant, business, locations } = await module
            .get(LocationTestUtil)
            .seedLocations(P, undefined, 1));

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        // Locations cascade with their tenant; the business goes last
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => {
        currentUser = undefined;
    });

    describe('POST /locations', () => {
        it('rejects a location admin who is not the owner with 403', async () => {
            currentUser = locationAdmin();
            await request(app.getHttpServer())
                .post('/locations')
                .send({ name: `${P}-by-admin`, businessId: business.id })
                .expect(403);
            expect(
                await locationRepo.findOne({
                    where: { name: `${P}-by-admin` },
                }),
            ).toBeNull();
        });

        it('creates a location in the given business for the owner', async () => {
            currentUser = owner();
            const res = await request(app.getHttpServer())
                .post('/locations')
                .send({ name: `${P}-by-owner`, businessId: business.id })
                .expect(201);
            expect(res.body).toMatchObject({
                name: `${P}-by-owner`,
                businessId: business.id,
            });
        });

        it('rejects a create without a business as INVALID_REQUEST', async () => {
            currentUser = owner();
            const res = await request(app.getHttpServer())
                .post('/locations')
                .send({ name: `${P}-no-business` })
                .expect(400);
            const body = res.body as ErrorResponseDto;
            expect(body.code).toBe('INVALID_REQUEST');
        });
    });

    describe('PUT /locations/:id', () => {
        it('rejects a businessId in the body: the update DTO has none', async () => {
            currentUser = owner();
            const res = await request(app.getHttpServer())
                .put(`/locations/${locations[0].id}`)
                .send({ name: `${P}-moved`, businessId: business.id + 1 })
                .expect(400);
            expect((res.body as ErrorResponseDto).code).toBe('INVALID_REQUEST');
            const reloaded = await locationRepo.findOneByOrFail({
                id: locations[0].id,
            });
            expect(reloaded.businessId).toBe(business.id);
        });
    });
});
