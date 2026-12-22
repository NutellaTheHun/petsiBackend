import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { User } from '../../users/entities/user.entities';
import { UserService } from '../../users/services/user.service';
import { getAuthTestingModule } from '../utils/auth-testing-module';
import { JwtPayload } from '../utils/jwt-payload';
import { AuthService } from './auth.service';

const P = `t${Date.now()}`;

describe('AuthService', () => {
    let service: AuthService;
    let userService: UserService;
    let roleRepo: Repository<Role>;
    let userRepo: Repository<User>;
    let requestContext: TestRequestContextService;
    let jwtService: JwtService;
    let testCtx: DatabaseTestContext;

    let roles: Role[];
    let loginUser: User;

    const loginName = `${P}-loginUser`;
    const loginPassword = 'loginPassword';

    const decode = (token: string) => jwtService.decode<JwtPayload>(token);

    async function createUser(
        name: string,
        password: string,
        roleIds: number[],
    ): Promise<User> {
        const user = await userService.create({
            name,
            password,
            email: `${name}@email.com`,
            isOwner: false,
            roleIds,
        });
        testCtx.addCleanupFunction(async () => {
            await userRepo.delete(user.id);
        });
        return user;
    }

    beforeAll(async () => {
        const module: TestingModule = await getAuthTestingModule();
        userService = module.get<UserService>(UserService);
        service = module.get<AuthService>(AuthService);
        roleRepo = module.get(getRepositoryToken(Role));
        userRepo = module.get(getRepositoryToken(User));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
        jwtService = module.get(JwtService);

        roles = await roleRepo.save([
            { name: `${P}-role-a` } as Role,
            { name: `${P}-role-b` } as Role,
        ]);

        loginUser = await userService.create({
            name: loginName,
            password: loginPassword,
            email: `${loginName}@email.com`,
            isOwner: false,
            roleIds: [],
        });
    });

    afterAll(async () => {
        await userRepo.delete(loginUser.id);
        await roleRepo.delete(roles.map((r) => r.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        requestContext.setContext({ isOwner: false });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('signs in by username alone and issues a JWT', async () => {
        const result = await service.signIn(loginName, loginPassword);

        expect(result.access_token).not.toBeNull();
        const payload = decode(result.access_token) as Record<string, unknown>;
        expect(payload.sub).toBe(loginUser.id);
        expect(payload.username).toBe(loginName);
        expect(payload.isOwner).toBe(false);
        expect(payload.roles).toEqual([]);
        // User id, username, flat roles and the owner flag (plus the JWT's
        // own iat/exp), and nothing else.
        expect(Object.keys(payload).sort()).toEqual([
            'exp',
            'iat',
            'isOwner',
            'roles',
            'sub',
            'username',
        ]);
    });

    it('should fail sign in (incorrect password)', async () => {
        await expect(
            service.signIn(loginName, 'wrongPassword'),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('should fail sign in (no user)', async () => {
        await expect(
            service.signIn(`${P}-nonExistingUser`, 'wrongPassword'),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('signs a flat roles claim with no locations or features claim', async () => {
        const user = await createUser(
            `${P}-roleUser`,
            'rolePassword',
            roles.map((r) => r.id),
        );

        const result = await service.signIn(user.name, 'rolePassword');
        const payload = decode(result.access_token) as Record<string, unknown>;

        expect([...(payload.roles as string[])].sort()).toEqual(
            roles.map((r) => r.name).sort(),
        );
        expect(payload).not.toHaveProperty('locations');
        expect(payload).not.toHaveProperty('features');
        expect([...result.roles].sort()).toEqual(
            roles.map((r) => r.name).sort(),
        );
        expect(result).not.toHaveProperty('features');
    });
});
