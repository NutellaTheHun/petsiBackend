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
import { User } from '../entities/user.entities';
import { userToDto } from '../utils/entity-transformers/user.dto.transformer';
import { UserTestUtil } from '../utils/user-test.util';
import { getUserTestingModule } from '../utils/user-testing-module';

const P = `t${Date.now()}`;

const bodyOf = (res: request.Response) => res.body as ErrorResponseDto;
const validationErrorsOf = (res: request.Response) =>
    (res.body as { details: { validationErrors: ValidationErrorResponse } })
        .details.validationErrors;

/**
 * Owner-flag changes over HTTP. `/users` is `@Roles(ROLE_ADMIN)`, so the
 * non-owner here is an admin: it gets past `RoleGuard` and is
 * stopped by the user validator. The rules themselves are covered in
 * `user.validator.spec.ts`.
 */
describe('user controller (owner flag)', () => {
    let app: INestApplication;
    let userRepo: Repository<User>;
    let users: User[];
    let target: User;
    let restoreOwners: () => Promise<void>;
    let currentUser: TestUser;

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        userRepo = module.get(getRepositoryToken(User));
        const testUtil = module.get(UserTestUtil);

        ({ users } = await testUtil.seedUsers(P));
        [target] = users;
        // "Last owner" is global: clear every other owner in the shared test
        // DB for the duration, so the last-owner case below is deterministic.
        restoreOwners = await testUtil.suspendOtherOwners(
            users.map((u) => u.id),
        );

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await restoreOwners();
        await userRepo.delete(users.map((u) => u.id));
        await app.close();
    });

    const admin = (): TestUser => ({
        isOwner: false,
        roles: [ROLE_ADMIN],
    });
    const owner = (): TestUser => ({
        isOwner: true,
        roles: [],
    });

    /** A full PUT of the stored target (current version), with `isOwner`. */
    const putOwnerFlag = async (isOwner: boolean) => {
        const stored = await userRepo.findOneByOrFail({ id: target.id });
        return request(app.getHttpServer())
            .put(`/users/${target.id}`)
            .send(userToDto(stored, { isOwner }));
    };
    const promote = () => putOwnerFlag(true);

    it('rejects an owner-flag change by a non-owner admin with a validation error', async () => {
        currentUser = admin();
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
        currentUser = admin();
        const before = await userRepo.findOneByOrFail({ id: target.id });
        const res = await putOwnerFlag(false);

        expect(res.status).toBe(200);
        expect((res.body as User).version).toBe(before.version + 1);
    });

    it('rejects a non-owner creating an owner with a validation error', async () => {
        currentUser = admin();
        const res = await request(app.getHttpServer())
            .post('/users')
            .send({
                name: `${P}-new-owner`,
                password: 'password123',
                email: null,
                isOwner: true,
                roleIds: [],
            });

        expect(res.status).toBe(400);
        expect(bodyOf(res).code).toBe('VALIDATION_ERROR');
    });

    it('rejects a create without a password as INVALID_REQUEST', async () => {
        currentUser = admin();
        const res = await request(app.getHttpServer())
            .post('/users')
            .send({
                name: `${P}-no-password`,
                email: null,
                isOwner: false,
                roleIds: [],
            });

        expect(res.status).toBe(400);
        expect(bodyOf(res).code).toBe('INVALID_REQUEST');
    });

    it('lets the owner make the same change', async () => {
        currentUser = owner();
        const res = await promote();

        expect(res.status).toBe(200);
        const row = await userRepo.findOneByOrFail({ id: target.id });
        expect(row.isOwner).toBe(true);
    });

    // Depends on the previous test: target is now the only owner.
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
