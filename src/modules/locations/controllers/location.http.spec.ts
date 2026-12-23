import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { ErrorResponseDto } from '../../../common/exceptions/error-response.dto';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Business } from '../../businesses/entities/business.entity';
import { ROLE_ADMIN, ROLE_MANAGER } from '../../roles/utils/constants';
import { Location } from '../entities/location.entity';
import { locationToDto } from '../utils/entity-transformers/location.dto.transformer';
import { LocationTestUtil } from '../utils/location-test.util';
import { getLocationsTestingModule } from '../utils/locations-testing.module';

const P = `t${Date.now()}`;

describe('location controller (HTTP)', () => {
    let app: INestApplication;
    let locationRepo: Repository<Location>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let locations: Location[];
    let currentUser: TestUser | undefined;

    const admin = (): TestUser => ({
        roles: [ROLE_ADMIN],
    });
    // A manager doesn't pass the admin gate.
    const manager = (): TestUser => ({
        roles: [ROLE_MANAGER],
    });

    beforeAll(async () => {
        const module: TestingModule = await getLocationsTestingModule();
        locationRepo = module.get(getRepositoryToken(Location));
        businessRepo = module.get(getRepositoryToken(Business));

        ({ business, locations } = await module
            .get(LocationTestUtil)
            .seedLocations(P, 1));

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        // Every location in the business (including ones a test created),
        // then the business (restrict FK)
        await locationRepo.delete({ businessId: business.id });
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => {
        currentUser = undefined;
    });

    describe('POST /locations', () => {
        it('rejects a manager with 403', async () => {
            currentUser = manager();
            await request(app.getHttpServer())
                .post('/locations')
                .send({
                    name: `${P}-by-manager`,
                    businessId: business.id,
                    address: null,
                    phoneNumber: null,
                    email: null,
                })
                .expect(403);
            expect(
                await locationRepo.findOne({
                    where: { name: `${P}-by-manager` },
                }),
            ).toBeNull();
        });

        it('creates a location in the given business for an admin', async () => {
            currentUser = admin();
            const res = await request(app.getHttpServer())
                .post('/locations')
                .send({
                    name: `${P}-by-admin`,
                    businessId: business.id,
                    address: null,
                    phoneNumber: null,
                    email: null,
                })
                .expect(201);
            expect(res.body).toMatchObject({
                name: `${P}-by-admin`,
                businessId: business.id,
                version: 1,
            });
        });

        it('rejects a create without a business as INVALID_REQUEST', async () => {
            currentUser = admin();
            const res = await request(app.getHttpServer())
                .post('/locations')
                .send({
                    name: `${P}-no-business`,
                    address: null,
                    phoneNumber: null,
                    email: null,
                })
                .expect(400);
            const body = res.body as ErrorResponseDto;
            expect(body.code).toBe('INVALID_REQUEST');
        });
    });

    describe('PUT /locations/:id', () => {
        it('rejects a changed businessId as IMMUTABLE_FIELD', async () => {
            currentUser = admin();
            const res = await request(app.getHttpServer())
                .put(`/locations/${locations[0].id}`)
                .send(
                    locationToDto(locations[0], {
                        name: `${P}-moved`,
                        businessId: business.id + 1,
                    }),
                )
                .expect(400);
            expect((res.body as ErrorResponseDto).code).toBe(
                'VALIDATION_ERROR',
            );
            expect(JSON.stringify(res.body)).toContain('IMMUTABLE_FIELD');
            const reloaded = await locationRepo.findOneByOrFail({
                id: locations[0].id,
            });
            expect(reloaded.businessId).toBe(business.id);
        });

        it('rejects a PUT missing a nullable field as INVALID_REQUEST', async () => {
            currentUser = admin();
            const { email: _email, ...body } = locationToDto(locations[0]);
            const res = await request(app.getHttpServer())
                .put(`/locations/${locations[0].id}`)
                .send(body)
                .expect(400);
            expect((res.body as ErrorResponseDto).code).toBe('INVALID_REQUEST');
        });

        it('updates with the echoed business and returns the next version', async () => {
            currentUser = admin();
            const res = await request(app.getHttpServer())
                .put(`/locations/${locations[0].id}`)
                .send(
                    locationToDto(locations[0], {
                        name: `${P}-renamed`,
                        address: '1 Main St',
                    }),
                )
                .expect(200);
            expect(res.body).toMatchObject({
                name: `${P}-renamed`,
                address: '1 Main St',
                businessId: business.id,
                version: locations[0].version + 1,
            });
        });
    });
});
