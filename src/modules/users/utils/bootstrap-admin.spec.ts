import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { hashPassword } from '../../auth/utils/hash';
import { Role } from '../../roles/entities/role.entity';
import { User } from '../entities/user.entities';
import { UserService } from '../services/user.service';
import { bootstrapAdmin } from './bootstrap-admin';
import { UserTestUtil } from './user-test.util';
import { getUserTestingModule } from './user-testing-module';

const P = `t${Date.now()}`;

describe('bootstrapAdmin', () => {
    let userService: UserService;
    let userRepo: Repository<User>;
    let roleRepo: Repository<Role>;
    let requestContext: TestRequestContextService;
    let testCtx: DatabaseTestContext;
    let adminRole: Role;
    let otherRole: Role;

    const run = (username: string, password?: string) =>
        bootstrapAdmin(userService, roleRepo, requestContext, {
            username,
            password,
        });

    const storedRoleIds = async (id: number) =>
        (await userRepo.findOneOrFail({ where: { id } })).roles
            .map((role) => role.id)
            .sort((a, b) => a - b);

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        userService = module.get(UserService);
        userRepo = module.get(getRepositoryToken(User));
        roleRepo = module.get(getRepositoryToken(Role));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
        adminRole = await module.get(UserTestUtil).ensureAdminRole();
        otherRole = await roleRepo.save({ name: `${P}-role-other` });
    });

    afterAll(async () => {
        await roleRepo.delete(otherRole.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        requestContext.setContext({ userId: undefined });
        await testCtx.executeCleanupFunctions();
    });

    function registerCleanup(name: string) {
        testCtx.addCleanupFunction(async () => {
            await userRepo.delete({ name });
        });
    }

    it('creates the user with admin once when run twice for the same username', async () => {
        const name = `${P}-new-admin`;
        registerCleanup(name);

        const first = await run(name, 'secret123');
        const second = await run(name, 'secret123');

        expect(first.outcome).toBe('created');
        expect(second.outcome).toBe('unchanged');
        expect(second.user.id).toBe(first.user.id);

        const rows = await userRepo.find({ where: { name } });
        expect(rows).toHaveLength(1);
        expect(rows[0].roles.map((role) => role.id)).toEqual([adminRole.id]);
        expect(rows[0].password).not.toBe('secret123');
        expect(rows[0].version).toBe(first.user.version);
    });

    it('adds admin to an existing user through a full DTO without changing other fields', async () => {
        const name = `${P}-staff`;
        registerCleanup(name);
        const before = await userRepo.save({
            name,
            email: `${P}-staff@example.com`,
            password: await hashPassword('staffpw'),
            roles: [otherRole],
        });

        const { outcome, user } = await run(name);

        expect(outcome).toBe('promoted');
        expect(user.id).toBe(before.id);
        const after = await userRepo.findOneOrFail({
            where: { id: before.id },
        });
        expect(await storedRoleIds(before.id)).toEqual(
            [adminRole.id, otherRole.id].sort((a, b) => a - b),
        );
        expect(after.name).toBe(before.name);
        expect(after.email).toBe(before.email);
        expect(after.password).toBe(before.password);
        expect(after.createdAt).toEqual(before.createdAt);
        expect(after.version).toBe(before.version + 1);
        expect(user.version).toBe(after.version);

        // idempotent: a re-run leaves the admin (and its version) alone
        const again = await run(name);
        expect(again.outcome).toBe('unchanged');
        const final = await userRepo.findOneOrFail({
            where: { id: before.id },
        });
        expect(final.version).toBe(after.version);
    });

    it('reloads and retries once when the loaded version is stale', async () => {
        const name = `${P}-stale-staff`;
        registerCleanup(name);
        const saved = await userRepo.save({
            name,
            email: null,
            password: await hashPassword('staffpw'),
        });
        // another write lands between the bootstrap's load and its update
        const stale = await userService.findByName(name);
        await userRepo.update(saved.id, {
            email: `${P}-stale@example.com`,
            version: saved.version + 1,
        });
        const spy = jest
            .spyOn(userService, 'findByName')
            .mockResolvedValueOnce(stale);

        try {
            const { outcome } = await run(name);
            expect(outcome).toBe('promoted');
        } finally {
            spy.mockRestore();
        }

        const after = await userRepo.findOneOrFail({
            where: { id: saved.id },
        });
        expect(after.roles.map((role) => role.id)).toEqual([adminRole.id]);
        expect(after.email).toBe(`${P}-stale@example.com`);
        expect(after.version).toBe(saved.version + 2);
    });

    it('requires a password to create a user that does not exist', async () => {
        const name = `${P}-no-password`;
        registerCleanup(name);

        await expect(run(name)).rejects.toThrow(/password is required/);
        expect(await userRepo.count({ where: { name } })).toBe(0);
    });

    it("leaves the caller's request context as it was", async () => {
        const name = `${P}-ctx-admin`;
        registerCleanup(name);
        requestContext.setContext({ userId: 9_999_999 });

        await run(name, 'secret123');

        expect(requestContext.get('userId')).toBe(9_999_999);
    });
});
