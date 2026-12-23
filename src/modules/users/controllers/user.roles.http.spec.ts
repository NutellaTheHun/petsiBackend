import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { TestUser } from '../../../test/test-user-guard';
import { Role } from '../../roles/entities/role.entity';
import { ROLE_ADMIN, ROLE_MANAGER } from '../../roles/utils/constants';
import { User } from '../entities/user.entities';
import { userToDto } from '../utils/entity-transformers/user.dto.transformer';
import { UserTestUtil } from '../utils/user-test.util';
import { getUserTestingModule } from '../utils/user-testing-module';

const P = `t${Date.now()}`;

/**
 * Users carry a flat role set written through their own `POST`/`PUT`
 * (`roleIds`), and user writes are admin-only.
 */
describe('user controller (flat roles)', () => {
    let app: INestApplication;
    let userRepo: Repository<User>;
    let roleRepo: Repository<Role>;
    let users: User[];
    let roles: Role[];
    let currentUser: TestUser;
    const createdIds: number[] = [];

    const admin = (): TestUser => ({ roles: [ROLE_ADMIN] });
    const manager = (): TestUser => ({
        roles: [ROLE_MANAGER],
    });

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        userRepo = module.get(getRepositoryToken(User));
        roleRepo = userRepo.manager.getRepository(Role);
        ({ users } = await module.get(UserTestUtil).seedUsers(P));
        roles = await roleRepo.save([
            { name: `${P}-role-a` } as Role,
            { name: `${P}-role-b` } as Role,
        ]);

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await userRepo.delete([...users.map((u) => u.id), ...createdIds]);
        await roleRepo.delete(roles.map((r) => r.id));
        await app.close();
    });

    const createBody = (name: string, roleIds: number[]) => ({
        name,
        password: 'secret123',
        email: null,
        roleIds,
    });

    it('an admin creates a user with roleIds, and the response carries the roles', async () => {
        currentUser = admin();
        const res = await request(app.getHttpServer())
            .post('/users')
            .send(createBody(`${P}-created`, [roles[0].id]))
            .expect(201);
        const body = res.body as User;
        createdIds.push(body.id);

        expect(body.roles).toEqual([
            expect.objectContaining({ id: roles[0].id, name: roles[0].name }),
        ]);
        expect(body).not.toHaveProperty('password');
    });

    it('rejects a POST without roleIds as INVALID_REQUEST', async () => {
        currentUser = admin();
        const { roleIds: _omit, ...withoutRoles } = createBody(
            `${P}-no-roles`,
            [],
        );
        const res = await request(app.getHttpServer())
            .post('/users')
            .send(withoutRoles)
            .expect(400);
        expect((res.body as { code: string }).code).toBe('INVALID_REQUEST');
    });

    it('rejects a POST without a password as INVALID_REQUEST', async () => {
        currentUser = admin();
        const { password: _omit, ...withoutPassword } = createBody(
            `${P}-no-password`,
            [],
        );
        const res = await request(app.getHttpServer())
            .post('/users')
            .send(withoutPassword)
            .expect(400);
        expect((res.body as { code: string }).code).toBe('INVALID_REQUEST');
    });

    describe('admin self-protection', () => {
        it("400 VALIDATION_ERROR on DELETE of the caller's own account, and the row stays", async () => {
            currentUser = { roles: [ROLE_ADMIN], userId: users[2].id };
            const res = await request(app.getHttpServer())
                .delete(`/users/${users[2].id}`)
                .expect(400);
            expect((res.body as { code: string }).code).toBe(
                'VALIDATION_ERROR',
            );
            expect(
                await userRepo.findOneBy({ id: users[2].id }),
            ).not.toBeNull();
        });

        it('204 on DELETE of another user', async () => {
            currentUser = { roles: [ROLE_ADMIN], userId: users[2].id };
            await request(app.getHttpServer())
                .delete(`/users/${users[3].id}`)
                .expect(204);
            expect(await userRepo.findOneBy({ id: users[3].id })).toBeNull();
        });
    });

    describe('user writes are admin-only', () => {
        beforeEach(() => {
            currentUser = manager();
        });

        it('403 on POST for a manager', async () => {
            await request(app.getHttpServer())
                .post('/users')
                .send(createBody(`${P}-by-manager`, []))
                .expect(403);
        });

        it('403 on PUT for a manager', async () => {
            const stored = await userRepo.findOneByOrFail({ id: users[0].id });
            await request(app.getHttpServer())
                .put(`/users/${stored.id}`)
                .send(userToDto(stored, { roleIds: [roles[1].id] }))
                .expect(403);
        });

        it('403 on DELETE for a manager', async () => {
            await request(app.getHttpServer())
                .delete(`/users/${users[1].id}`)
                .expect(403);
        });
    });
});
