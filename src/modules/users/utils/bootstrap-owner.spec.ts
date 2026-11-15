import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { hashPassword } from '../../auth/utils/hash';
import { User } from '../entities/user.entities';
import { UserService } from '../services/user.service';
import { bootstrapOwner } from './bootstrap-owner';
import { getUserTestingModule } from './user-testing-module';

const P = `t${Date.now()}`;

describe('bootstrapOwner', () => {
    let userService: UserService;
    let userRepo: Repository<User>;
    let tenantRepo: Repository<Tenant>;
    let requestContext: TestRequestContextService;
    let testCtx: DatabaseTestContext;
    let tenant: Tenant;

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        userService = module.get(UserService);
        userRepo = module.get(getRepositoryToken(User));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-subdomain`,
        });
    });

    afterAll(async () => {
        await userRepo.delete({ tenantId: tenant.id });
        await tenantRepo.delete(tenant.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        requestContext.setContext({ tenantId: undefined, isOwner: false });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    function registerCleanup(name: string) {
        testCtx.addCleanupFunction(async () => {
            await userRepo.delete({ name, tenantId: tenant.id });
        });
    }

    it('creates the owner once when run twice for the same username', async () => {
        const name = `${P}-new-owner`;
        registerCleanup(name);

        const first = await bootstrapOwner(userService, requestContext, {
            username: name,
            password: 'secret123',
            tenantId: tenant.id,
        });
        const second = await bootstrapOwner(userService, requestContext, {
            username: name,
            password: 'secret123',
            tenantId: tenant.id,
        });

        expect(first.outcome).toBe('created');
        expect(second.outcome).toBe('unchanged');
        expect(second.user.id).toBe(first.user.id);

        const rows = await userRepo.find({
            where: { name, tenantId: tenant.id },
        });
        expect(rows).toHaveLength(1);
        expect(rows[0].isOwner).toBe(true);
        expect(rows[0].password).not.toBe('secret123');
    });

    it('promotes an existing non-owner without changing other fields', async () => {
        const name = `${P}-staff`;
        registerCleanup(name);
        const before = await userRepo.save({
            tenantId: tenant.id,
            name,
            email: `${P}-staff@example.com`,
            password: await hashPassword('staffpw'),
            isOwner: false,
        });

        const { outcome, user } = await bootstrapOwner(
            userService,
            requestContext,
            { username: name, tenantId: tenant.id },
        );

        expect(outcome).toBe('promoted');
        expect(user.id).toBe(before.id);
        const after = await userRepo.findOneOrFail({
            where: { id: before.id },
        });
        expect(after.isOwner).toBe(true);
        expect(after.name).toBe(before.name);
        expect(after.email).toBe(before.email);
        expect(after.password).toBe(before.password);
        expect(after.tenantId).toBe(before.tenantId);
        expect(after.createdAt).toEqual(before.createdAt);
    });

    it('requires a password to create a user that does not exist', async () => {
        const name = `${P}-no-password`;
        registerCleanup(name);

        await expect(
            bootstrapOwner(userService, requestContext, {
                username: name,
                tenantId: tenant.id,
            }),
        ).rejects.toThrow(/password is required/);
        expect(
            await userRepo.count({ where: { name, tenantId: tenant.id } }),
        ).toBe(0);
    });

    it("leaves the caller's request context as it was", async () => {
        const name = `${P}-ctx-owner`;
        registerCleanup(name);

        await bootstrapOwner(userService, requestContext, {
            username: name,
            password: 'secret123',
            tenantId: tenant.id,
        });

        expect(requestContext.get('isOwner')).toBe(false);
        expect(requestContext.get('tenantId')).toBeUndefined();
    });
});
