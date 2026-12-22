import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { DtoValidationException } from '../../../common/exceptions/dto-validation-exception';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { isPassHashMatch } from '../../auth/utils/hash';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { CreateUserDto } from '../dto/create-user.dto';
import { User } from '../entities/user.entities';
import { userToDto } from '../utils/entity-transformers/user.dto.transformer';
import { UserTestUtil } from '../utils/user-test.util';
import { getUserTestingModule } from '../utils/user-testing-module';
import { UserService } from './user.service';

const P = `t${Date.now()}`;

describe('User Service', () => {
    let userTestingUtil: UserTestUtil;
    let usersService: UserService;
    let testCtx: DatabaseTestContext;
    let userRepo: Repository<User>;
    let requestContext: TestRequestContextService;

    let users: User[];

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        usersService = module.get(UserService);
        userTestingUtil = module.get<UserTestUtil>(UserTestUtil);
        userRepo = module.get(getRepositoryToken(User));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        ({ users } = await userTestingUtil.seedUsers(P));
    });

    afterAll(async () => {
        await userRepo.delete(users.map((u) => u.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        requestContext.setContext({ isOwner: false });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    const storedPassword = async (id: number) =>
        (await userRepo.findOneOrFail({ where: { id } })).password;

    describe('user lifecycle', () => {
        let user: User;

        it('creates a user at version 1 and does not return the password', async () => {
            user = await usersService.create(
                plainToInstance(CreateUserDto, {
                    name: `${P}-user-create`,
                    password: 'secret123',
                    email: `${P}-user-create@example.com`,
                    isOwner: false,
                    version: 7, // ignored on create
                    roleIds: [],
                }),
            );
            expect(user.id).toBeDefined();
            expect(user.email).toBe(`${P}-user-create@example.com`);
            expect(user.version).toBe(1);
            expect((user as { password?: unknown }).password).toBeUndefined();
            expect(
                await isPassHashMatch(
                    'secret123',
                    await storedPassword(user.id),
                ),
            ).toBe(true);
        });

        it('updates without a password, keeping the stored hash, and returns the next version', async () => {
            const hashBefore = await storedPassword(user.id);

            const updated = await usersService.update(
                user.id,
                userToDto(user, {
                    name: `${P}-user-updated`,
                    email: `${P}-user-updated@example.com`,
                }),
            );

            expect(updated.version).toBe(2);
            expect(
                (updated as { password?: unknown }).password,
            ).toBeUndefined();
            const row = await userRepo.findOneOrFail({
                where: { id: user.id },
            });
            expect(row.name).toBe(`${P}-user-updated`);
            expect(row.email).toBe(`${P}-user-updated@example.com`);
            expect(row.password).toBe(hashBefore);
            user = updated;
        });

        it('updates with a password, storing a new hash that authenticates', async () => {
            const hashBefore = await storedPassword(user.id);

            const updated = await usersService.update(
                user.id,
                userToDto(user, { password: 'newSecret456' }),
            );

            expect(updated.version).toBe(3);
            const hashAfter = await storedPassword(user.id);
            expect(hashAfter).not.toBe(hashBefore);
            expect(await isPassHashMatch('newSecret456', hashAfter)).toBe(true);
            expect(await isPassHashMatch('secret123', hashAfter)).toBe(false);
            user = updated;
        });

        it('rejects a stale version with VERSION_CONFLICT and leaves the row', async () => {
            await expect(
                usersService.update(
                    user.id,
                    userToDto(user, {
                        name: `${P}-user-stale`,
                        version: user.version - 1,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);

            const row = await userRepo.findOneOrFail({
                where: { id: user.id },
            });
            expect(row.name).toBe(`${P}-user-updated`);
            expect(row.version).toBe(user.version);
        });

        it('rejects an update without a version as INVALID_REQUEST', async () => {
            await expect(
                usersService.update(
                    user.id,
                    userToDto(user, { version: undefined }),
                ),
            ).rejects.toThrow(DtoValidationException);
        });

        it('should remove user', async () => {
            const deleteResult = await usersService.remove(user.id);
            expect(deleteResult).toBe(true);
            await expect(usersService.findOne(user.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('rejects a create without a password as INVALID_REQUEST', async () => {
        const name = `${P}-no-password`;
        await expect(
            usersService.create(
                plainToInstance(CreateUserDto, {
                    name,
                    email: null,
                    isOwner: false,
                    roleIds: [],
                }),
            ),
        ).rejects.toThrow(DtoValidationException);
        expect(await userRepo.count({ where: { name } })).toBe(0);
    });

    it('should find seeded user in findAll search results', async () => {
        const result = await usersService.findAll({
            search: `${P}-user`,
            limit: 100,
        });
        const found = result.items.find((u) => u.id === users[0].id);
        expect(found).toBeDefined();
        expect(
            result.items.every((u) =>
                u.name.toLowerCase().includes(P.toLowerCase()),
            ),
        ).toBe(true);
    });

    it('should find one user', async () => {
        const result = await usersService.findOne(users[0].id);
        expect(result.id).toEqual(users[0].id);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(usersService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('global users', () => {
        it('rejects a duplicate username', async () => {
            await expect(
                usersService.create(
                    plainToInstance(CreateUserDto, {
                        name: users[0].name,
                        password: 'secret123',
                        email: null,
                        isOwner: false,
                        roleIds: [],
                    }),
                ),
            ).rejects.toThrow(ValidationException);
        });
    });

    describe('remove (last owner)', () => {
        let restoreOwners: () => Promise<void>;

        beforeAll(async () => {
            restoreOwners = await userTestingUtil.suspendOtherOwners(
                users.map((u) => u.id),
            );
        });

        afterAll(async () => {
            await restoreOwners();
        });

        afterEach(async () => {
            await userRepo.update(
                users.map((u) => u.id),
                { isOwner: false },
            );
        });

        it('refuses to remove the last owner and keeps the row', async () => {
            await userRepo.update(users[4].id, { isOwner: true });

            await expect(usersService.remove(users[4].id)).rejects.toThrow(
                ValidationException,
            );
            await expect(
                userRepo.findOneByOrFail({ id: users[4].id }),
            ).resolves.toBeDefined();
        });

        it('removes an owner when another owner exists', async () => {
            const extra = await usersService.create(
                plainToInstance(CreateUserDto, {
                    name: `${P}-removable-owner`,
                    password: 'secret123',
                    email: null,
                    isOwner: false,
                    roleIds: [],
                }),
            );
            await userRepo.update([users[4].id, extra.id], { isOwner: true });

            await expect(usersService.remove(extra.id)).resolves.toBe(true);
            expect(await userRepo.findOneBy({ id: extra.id })).toBeNull();
        });
    });
    describe('role set', () => {
        let roleRepo: Repository<Role>;
        let roles: Role[];
        let user: User;

        const roleIdsOf = (u: User) => u.roles.map((r) => r.id).sort();
        const storedRoleIds = async (id: number) =>
            roleIdsOf(
                await userRepo.findOneOrFail({
                    where: { id },
                    relations: { roles: true },
                }),
            );

        beforeAll(async () => {
            roleRepo = userRepo.manager.getRepository(Role);
            roles = await roleRepo.save([
                { name: `${P}-role-a` } as Role,
                { name: `${P}-role-b` } as Role,
                { name: `${P}-role-c` } as Role,
            ]);
        });

        afterAll(async () => {
            if (user) await userRepo.delete(user.id);
            await roleRepo.delete(roles.map((r) => r.id));
        });

        it('creates a user with roleIds and returns the roles with names', async () => {
            user = await usersService.create(
                plainToInstance(CreateUserDto, {
                    name: `${P}-user-roles`,
                    password: 'secret123',
                    email: null,
                    isOwner: false,
                    roleIds: [roles[0].id, roles[1].id],
                }),
            );
            expect(user.roles.map((r) => ({ id: r.id, name: r.name }))).toEqual(
                expect.arrayContaining([
                    { id: roles[0].id, name: roles[0].name },
                    { id: roles[1].id, name: roles[1].name },
                ]),
            );
            expect(user.roles).toHaveLength(2);
            expect(await storedRoleIds(user.id)).toEqual(
                [roles[0].id, roles[1].id].sort(),
            );
        });

        it('replaces the full role set on update and returns it', async () => {
            const updated = await usersService.update(
                user.id,
                userToDto(user, { roleIds: [roles[1].id, roles[2].id] }),
            );
            expect(roleIdsOf(updated)).toEqual(
                [roles[1].id, roles[2].id].sort(),
            );
            expect(await storedRoleIds(user.id)).toEqual(
                [roles[1].id, roles[2].id].sort(),
            );
            user = updated;
        });

        it('clears every role with []', async () => {
            const updated = await usersService.update(
                user.id,
                userToDto(user, { roleIds: [] }),
            );
            expect(updated.roles).toEqual([]);
            expect(await storedRoleIds(user.id)).toEqual([]);
            user = updated;
        });

        it('findOne and findAll include the roles', async () => {
            user = await usersService.update(
                user.id,
                userToDto(user, { roleIds: [roles[0].id] }),
            );

            const one = await usersService.findOne(user.id);
            expect(one.roles.map((r) => r.name)).toEqual([roles[0].name]);

            const page = await usersService.findAll({
                search: `${P}-user-roles`,
            });
            const listed = page.items.find((u) => u.id === user.id);
            expect(listed?.roles.map((r) => r.name)).toEqual([roles[0].name]);
        });
    });
});
