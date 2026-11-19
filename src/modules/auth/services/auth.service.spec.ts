import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { UserLocation } from '../../locations/entities/user-location.entity';
import { UserLocationService } from '../../locations/services/user-location.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entities';
import { UserService } from '../../users/services/user.service';
import { getAuthTestingModule } from '../utils/auth-testing-module';
import { JwtPayload } from '../utils/jwt-payload';
import { AuthService } from './auth.service';

const P = `t${Date.now()}`;

describe('AuthService', () => {
    let service: AuthService;
    let userService: UserService;
    let userLocationService: UserLocationService;
    let tenantRepo: Repository<Tenant>;
    let locationRepo: Repository<Location>;
    let businessRepo: Repository<Business>;
    let roleRepo: Repository<Role>;
    let userRepo: Repository<User>;
    let userLocationRepo: Repository<UserLocation>;
    let requestContext: TestRequestContextService;
    let jwtService: JwtService;
    let testCtx: DatabaseTestContext;

    let tenant: Tenant;
    let business: Business;
    let otherBusiness: Business;
    let location: Location;
    let otherLocation: Location;
    let role: Role;
    let loginUser: User;

    const loginName = `${P}-loginUser`;
    const loginPassword = 'loginPassword';

    const decode = (token: string) => jwtService.decode<JwtPayload>(token);

    async function createUser(name: string, password: string): Promise<User> {
        const user = await userService.create({
            name,
            password,
            email: `${name}@email.com`,
        });
        testCtx.addCleanupFunction(async () => {
            await userRepo.delete(user.id);
        });
        return user;
    }

    async function assign(
        user: User,
        at: Location,
        roles: Role[],
    ): Promise<UserLocation> {
        const assignment = await userLocationRepo.save({
            locationId: at.id,
            user,
            roles,
        } as UserLocation);
        testCtx.addCleanupFunction(async () => {
            await userLocationRepo.delete(assignment.id);
        });
        return assignment;
    }

    beforeAll(async () => {
        const module: TestingModule = await getAuthTestingModule();
        userService = module.get<UserService>(UserService);
        userLocationService = module.get(UserLocationService);
        service = module.get<AuthService>(AuthService);
        tenantRepo = module.get(getRepositoryToken(Tenant));
        locationRepo = module.get(getRepositoryToken(Location));
        businessRepo = locationRepo.manager.getRepository(Business);
        roleRepo = module.get(getRepositoryToken(Role));
        userRepo = module.get(getRepositoryToken(User));
        userLocationRepo = module.get(getRepositoryToken(UserLocation));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
        jwtService = module.get(JwtService);

        // Location is still tenant-scoped until tenancy goes.
        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-subdomain`,
        });
        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, `${P}-other`);
        location = await locationRepo.save({
            name: `${P}-location`,
            businessId: business.id,
            tenant,
        } as Location);
        otherLocation = await locationRepo.save({
            name: `${P}-other-location`,
            businessId: otherBusiness.id,
            tenant,
        } as Location);
        role = await roleRepo.save({ name: `${P}-role` } as Role);

        loginUser = await userService.create({
            name: loginName,
            password: loginPassword,
            email: `${loginName}@email.com`,
        });
    });

    afterAll(async () => {
        await userRepo.delete(loginUser.id);
        await roleRepo.delete(role.id);
        await locationRepo.delete([location.id, otherLocation.id]);
        await businessRepo.delete([business.id, otherBusiness.id]);
        await tenantRepo.delete(tenant.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
        requestContext.setContext({ isOwner: false });
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('signs in by username alone and issues a JWT', async () => {
        const result = await service.signIn(
            loginName,
            loginPassword,
            tenant.id,
        );

        expect(result.access_token).not.toBeNull();
        const payload = decode(result.access_token) as Record<string, unknown>;
        expect(payload.sub).toBe(loginUser.id);
        expect(payload.tenantId).toBe(tenant.id);
        expect(payload.isOwner).toBe(false);
        expect(payload.locations).toEqual([]);
        expect(payload.roles).toBeUndefined();
        expect(payload.features).toBeUndefined();
    });

    it('should fail sign in (incorrect password)', async () => {
        await expect(
            service.signIn(loginName, 'wrongPassword', tenant.id),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('should fail sign in (no user)', async () => {
        await expect(
            service.signIn(`${P}-nonExistingUser`, 'wrongPassword', tenant.id),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('signs the per-location role claim and no features claim', async () => {
        const user = await createUser(`${P}-roleUser`, 'rolePassword');
        await assign(user, location, [role]);

        const result = await service.signIn(
            user.name,
            'rolePassword',
            tenant.id,
        );
        const payload = decode(result.access_token) as Record<string, unknown>;

        expect(payload.locations).toEqual([
            { locationId: location.id, roles: [role.name] },
        ]);
        expect(payload.features).toBeUndefined();
        expect(result.roles).toEqual([role.name]);
        expect(result).not.toHaveProperty('features');
    });

    it('one login reaches assigned locations in both businesses', async () => {
        const user = await createUser(`${P}-twoBizUser`, 'twoBizPassword');
        const here = await assign(user, location, [role]);
        const there = await assign(user, otherLocation, [role]);

        const result = await service.signIn(
            user.name,
            'twoBizPassword',
            tenant.id,
        );
        const payload = decode(result.access_token);

        expect(
            [...(payload.locations ?? [])].sort(
                (a, b) => a.locationId - b.locationId,
            ),
        ).toEqual(
            [
                { locationId: location.id, roles: [role.name] },
                { locationId: otherLocation.id, roles: [role.name] },
            ].sort((a, b) => a.locationId - b.locationId),
        );

        // With the token's claims as the request context (what AuthGuard
        // sets), location-scoped reads succeed at both businesses' locations.
        requestContext.setContext({
            isOwner: payload.isOwner,
            locations: payload.locations,
        });
        await expect(userLocationService.findOne(here.id)).resolves.toEqual(
            expect.objectContaining({ locationId: location.id }),
        );
        await expect(userLocationService.findOne(there.id)).resolves.toEqual(
            expect.objectContaining({ locationId: otherLocation.id }),
        );
    });
});
