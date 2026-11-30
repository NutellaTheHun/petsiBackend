import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { hashPassword } from '../../auth/utils/hash';
import { User } from '../entities/user.entities';
import { UserService } from '../services/user.service';
import { bootstrapOwner } from './bootstrap-owner';
import { getUserTestingModule } from './user-testing-module';

const P = `t${Date.now()}`;

describe('bootstrapOwner', () => {
    let userService: UserService;
    let userRepo: Repository<User>;
    let requestContext: TestRequestContextService;
    let testCtx: DatabaseTestContext;

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        userService = module.get(UserService);
        userRepo = module.get(getRepositoryToken(User));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        requestContext.setContext({ isOwner: false });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    function registerCleanup(name: string) {
        testCtx.addCleanupFunction(async () => {
            await userRepo.delete({ name });
        });
    }

    it('creates the owner once when run twice for the same username', async () => {
        const name = `${P}-new-owner`;
        registerCleanup(name);

        const first = await bootstrapOwner(userService, requestContext, {
            username: name,
            password: 'secret123',
        });
        const second = await bootstrapOwner(userService, requestContext, {
            username: name,
            password: 'secret123',
        });

        expect(first.outcome).toBe('created');
        expect(second.outcome).toBe('unchanged');
        expect(second.user.id).toBe(first.user.id);

        const rows = await userRepo.find({
            where: { name },
        });
        expect(rows).toHaveLength(1);
        expect(rows[0].isOwner).toBe(true);
        expect(rows[0].password).not.toBe('secret123');
    });

    it('promotes an existing non-owner through a full DTO without changing other fields', async () => {
        const name = `${P}-staff`;
        registerCleanup(name);
        const before = await userRepo.save({
            name,
            email: `${P}-staff@example.com`,
            password: await hashPassword('staffpw'),
            isOwner: false,
        });

        const { outcome, user } = await bootstrapOwner(
            userService,
            requestContext,
            { username: name },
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
        expect(after.createdAt).toEqual(before.createdAt);
        expect(after.version).toBe(before.version + 1);
        expect(user.version).toBe(after.version);

        // idempotent: a re-run leaves the owner (and its version) alone
        const again = await bootstrapOwner(userService, requestContext, {
            username: name,
        });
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
            isOwner: false,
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
            const { outcome } = await bootstrapOwner(
                userService,
                requestContext,
                { username: name },
            );
            expect(outcome).toBe('promoted');
        } finally {
            spy.mockRestore();
        }

        const after = await userRepo.findOneOrFail({
            where: { id: saved.id },
        });
        expect(after.isOwner).toBe(true);
        expect(after.email).toBe(`${P}-stale@example.com`);
        expect(after.version).toBe(saved.version + 2);
    });

    it('requires a password to create a user that does not exist', async () => {
        const name = `${P}-no-password`;
        registerCleanup(name);

        await expect(
            bootstrapOwner(userService, requestContext, {
                username: name,
            }),
        ).rejects.toThrow(/password is required/);
        expect(await userRepo.count({ where: { name } })).toBe(0);
    });

    it("leaves the caller's request context as it was", async () => {
        const name = `${P}-ctx-owner`;
        registerCleanup(name);

        await bootstrapOwner(userService, requestContext, {
            username: name,
            password: 'secret123',
        });

        expect(requestContext.get('isOwner')).toBe(false);
    });
});
