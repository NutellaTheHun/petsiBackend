import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { UserLocation } from '../../locations/entities/user-location.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { CreateUserDto } from '../../users/dto/create-user.dto';
import { UserService } from '../../users/services/user.service';
import { getAuthTestingModule } from '../utils/auth-testing-module';
import { AuthService } from './auth.service';

const P = `t${Date.now()}`;

describe('AuthService', () => {
    let service: AuthService;
    let userService: UserService;
    let tenantRepo: Repository<Tenant>;
    let locationRepo: Repository<Location>;
    let roleRepo: Repository<Role>;
    let userLocationRepo: Repository<UserLocation>;
    let requestContext: TestRequestContextService;
    let jwtService: JwtService;

    let tenant: Tenant;
    let otherTenant: Tenant;
    let business: Business;

    beforeAll(async () => {
        const module: TestingModule = await getAuthTestingModule();
        userService = module.get<UserService>(UserService);
        service = module.get<AuthService>(AuthService);
        tenantRepo = module.get(getRepositoryToken(Tenant));
        locationRepo = module.get(getRepositoryToken(Location));
        roleRepo = module.get(getRepositoryToken(Role));
        userLocationRepo = module.get(getRepositoryToken(UserLocation));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );
        jwtService = module.get(JwtService);

        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-subdomain`,
        });
        otherTenant = await tenantRepo.save({
            name: `${P}-other-tenant`,
            subdomain: `${P}-other-subdomain`,
        });
        business = await seedBusiness(
            locationRepo.manager.getRepository(Business),
            P,
        );
        requestContext.setContext({ tenantId: tenant.id });
    });

    afterAll(async () => {
        const userQueryBuilder = userService.getQueryBuilder();
        await userQueryBuilder.delete().execute();
        await tenantRepo.delete(tenant.id);
        await tenantRepo.delete(otherTenant.id);
        await locationRepo.manager.getRepository(Business).delete(business.id);
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    it('should sign in and issue a JWT scoped to the resolved tenant', async () => {
        const dto = {
            name: 'loginUser',
            password: 'loginPassword',
            email: 'loginUser@email.com',
        } as CreateUserDto;

        const creation = await userService.create(dto);
        if (!creation) {
            throw new Error('insert user failed');
        }

        const result = await service.signIn(dto.name, dto.password, tenant.id);

        expect(result.access_token).not.toBeNull();

        const payload = jwtService.decode<Record<string, unknown>>(
            result.access_token,
        );
        expect(payload.tenantId).toBe(tenant.id);
        expect(payload.isOwner).toBe(false);
        expect(payload.locations).toEqual([]);
        expect(payload.roles).toBeUndefined();
        expect(payload.features).toBeUndefined();
    });

    it('should fail sign in (incorrect password)', async () => {
        await expect(
            service.signIn('loginUser', 'wrongPassword', tenant.id),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('should fail sign in (no user)', async () => {
        await expect(
            service.signIn('nonExistingUser', 'wrongPassword', tenant.id),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('should fail sign in (credentials belong to a different tenant)', async () => {
        await expect(
            service.signIn('loginUser', 'loginPassword', otherTenant.id),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('signs the per-location role claim and no features claim', async () => {
        const location = await locationRepo.save({
            name: `${P}-location`,
            businessId: business.id,
            tenant,
        } as Location);
        const role = await roleRepo.save({
            name: `${P}-role`,
            tenantId: tenant.id,
        } as Role);

        const dto = {
            name: `${P}-roleUser`,
            password: 'rolePassword',
            email: `${P}-roleUser@email.com`,
        } as CreateUserDto;
        const user = await userService.create(dto);
        if (!user) {
            throw new Error('insert user failed');
        }
        const assignment = await userLocationRepo.save({
            tenantId: tenant.id,
            locationId: location.id,
            user,
            roles: [role],
        } as UserLocation);

        const result = await service.signIn(dto.name, dto.password, tenant.id);
        const payload = jwtService.decode<Record<string, unknown>>(
            result.access_token,
        );

        expect(payload.locations).toEqual([
            { locationId: location.id, roles: [role.name] },
        ]);
        expect(payload.features).toBeUndefined();
        expect(result.roles).toEqual([role.name]);
        expect(result).not.toHaveProperty('features');

        await userLocationRepo.delete(assignment.id);
        await roleRepo.delete(role.id);
        await locationRepo.delete(location.id);
    });
});
