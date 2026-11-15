import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { hashPassword } from '../auth/utils/hash';
import { Business } from '../businesses/entities/business.entity';
import { Location } from '../locations/entities/location.entity';
import { ROLE_ADMIN, ROLE_MANAGER, ROLE_STAFF } from '../roles/utils/constants';
import { Role } from '../roles/entities/role.entity';
import { Tenant } from '../tenants/entities/tenant.entity';
import { User } from '../users/entities/user.entities';

export interface ProvisionTenantInput {
    tenantName: string;
    subdomain: string;
    locationName: string;
    locationAddress?: string;
    locationPhoneNumber?: string;
    locationEmail?: string;
    adminName: string;
    adminPassword: string;
    adminEmail?: string;
}

export interface ProvisionTenantResult {
    tenant: Tenant;
    location: Location;
    roles: Role[];
    adminUser: User;
}

/**
 * Provisions a brand-new tenant end-to-end: the `Tenant` row, its first
 * `Location`, its own `admin`/`manager`/`staff` `Role` rows, and a first
 * owner `User`. Writes go straight through the repositories rather
 * than the domain `ServiceBase`s, the same way `SeedService`
 * (`src/modules/seed/seed.service.ts`) seeds roles/users — `RoleService`/
 * `UserService` extend `TenantScopedServiceBase`, which stamps `tenantId`
 * from `RequestContextService`, and there is no request/CLS context to read
 * that from when this runs out-of-band via `NestFactory.createApplicationContext`.
 *
 * The provisioned admin user is `isOwner: true` and deliberately gets
 * no `UserLocation` row: per `LocationScopedServiceBase.isLocationAuthorized`,
 * `isOwner` alone grants access to every location under the tenant.
 */
@Injectable()
export class TenantProvisioningService {
    constructor(
        @InjectRepository(Tenant)
        private readonly tenantRepo: Repository<Tenant>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,
        @InjectRepository(Role)
        private readonly roleRepo: Repository<Role>,
        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
    ) {}

    async provisionTenant(
        input: ProvisionTenantInput,
    ): Promise<ProvisionTenantResult> {
        const existing = await this.tenantRepo.findOne({
            where: { subdomain: input.subdomain },
        });
        if (existing) {
            throw new Error(
                `A tenant with subdomain "${input.subdomain}" already exists.`,
            );
        }

        const tenant = await this.tenantRepo.save({
            name: input.tenantName,
            subdomain: input.subdomain,
        });

        // Interim until tenancy goes (stage 7): every location needs a
        // business, so the tenant's first location gets one named after it.
        const business =
            (await this.businessRepo.findOne({
                where: { name: input.tenantName },
            })) ?? (await this.businessRepo.save({ name: input.tenantName }));

        const location = await this.locationRepo.save({
            businessId: business.id,
            tenant,
            name: input.locationName,
            address: input.locationAddress ?? null,
            phoneNumber: input.locationPhoneNumber ?? null,
            email: input.locationEmail ?? null,
        });

        const roles: Role[] = [];
        for (const roleName of [ROLE_ADMIN, ROLE_MANAGER, ROLE_STAFF]) {
            roles.push(
                await this.roleRepo.save({
                    tenantId: tenant.id,
                    name: roleName,
                }),
            );
        }

        const adminUser = await this.userRepo.save({
            tenantId: tenant.id,
            name: input.adminName,
            password: await hashPassword(input.adminPassword),
            email: input.adminEmail ?? null,
            isOwner: true,
        });

        return { tenant, location, roles, adminUser };
    }
}
