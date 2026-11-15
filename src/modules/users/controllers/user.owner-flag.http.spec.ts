import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { ErrorResponseDto } from '../../../common/exceptions/error-response.dto';
import { ValidationErrorResponse } from '../../../common/validation/validation-error';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../entities/user.entities';
import { UserTestUtil } from '../utils/user-test.util';
import { getUserTestingModule } from '../utils/user-testing-module';

const P = `t${Date.now()}`;

const bodyOf = (res: request.Response) => res.body as ErrorResponseDto;
const validationErrorsOf = (res: request.Response) =>
    (res.body as { details: { validationErrors: ValidationErrorResponse } })
        .details.validationErrors;

/**
 * Owner-flag changes over HTTP. `/users` is `@Roles(ROLE_ADMIN)`, so the
 * non-owner here is a per-location admin: it gets past `RoleGuard` and is
 * stopped by the user validator. The rules themselves are covered in
 * `user.validator.spec.ts`.
 */
describe('user controller (owner flag)', () => {
    let app: INestApplication;
    let userRepo: Repository<User>;
    let tenantRepo: Repository<Tenant>;
    let tenant: Tenant;
    let target: User;
    let currentUser: TestUser;

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        userRepo = module.get(getRepositoryToken(User));
        tenantRepo = module.get(getRepositoryToken(Tenant));

        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-user-owner-flag`,
        });
        ({
            users: [target],
        } = await module.get(UserTestUtil).seedUsers(P, tenant.id));

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await userRepo.delete({ tenantId: tenant.id });
        await tenantRepo.delete(tenant.id);
        await app.close();
    });

    const locationAdmin = (): TestUser => ({
        tenantId: tenant.id,
        isOwner: false,
        locations: [{ locationId: 1, roles: [ROLE_ADMIN] }],
    });
    const owner = (): TestUser => ({
        tenantId: tenant.id,
        isOwner: true,
        locations: [],
    });

    const promote = () =>
        request(app.getHttpServer())
            .put(`/users/${target.id}`)
            .send({ name: target.name, isOwner: true });

    it('rejects an owner-flag change by a non-owner admin with a validation error', async () => {
        currentUser = locationAdmin();
        const res = await promote();

        expect(res.status).toBe(400);
        expect(bodyOf(res).code).toBe('VALIDATION_ERROR');
        expect(validationErrorsOf(res)).toEqual({
            id: target.id,
            errorPayload: [
                { errorCode: 'IMMUTABLE_FIELD', fields: ['isOwner'] },
            ],
        });
        const row = await userRepo.findOneByOrFail({ id: target.id });
        expect(row.isOwner).toBe(false);
    });

    it('lets a non-owner admin echo the current value back', async () => {
        currentUser = locationAdmin();
        const res = await request(app.getHttpServer())
            .put(`/users/${target.id}`)
            .send({ name: target.name, isOwner: false });

        expect(res.status).toBe(200);
    });

    it('rejects a non-owner creating an owner with a validation error', async () => {
        currentUser = locationAdmin();
        const res = await request(app.getHttpServer())
            .post('/users')
            .send({
                name: `${P}-new-owner`,
                password: 'password123',
                isOwner: true,
            });

        expect(res.status).toBe(400);
        expect(bodyOf(res).code).toBe('VALIDATION_ERROR');
    });

    it('lets the owner make the same change', async () => {
        currentUser = owner();
        const res = await promote();

        expect(res.status).toBe(200);
        const row = await userRepo.findOneByOrFail({ id: target.id });
        expect(row.isOwner).toBe(true);
    });

    // Depends on the previous test: target is now the tenant's only owner.
    it('refuses to delete the last owner with a validation error', async () => {
        currentUser = owner();
        const res = await request(app.getHttpServer()).delete(
            `/users/${target.id}`,
        );

        expect(res.status).toBe(400);
        expect(validationErrorsOf(res)).toEqual({
            id: target.id,
            errorPayload: [
                { errorCode: 'CONFLICTING_VALUES', fields: ['isOwner'] },
            ],
        });
        await expect(
            userRepo.findOneByOrFail({ id: target.id }),
        ).resolves.toBeDefined();
    });
});
