import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { Location } from '../entities/location.entity';

/**
 * Shared spec seed helper: saves a location named `${P}-${suffix}` in
 * `business` and returns it. It registers no cleanup; the caller deletes the
 * location before the business (the business FK restricts deletes). Takes
 * the tenant too until tenancy is removed.
 */
export async function seedLocation(
    repo: Repository<Location>,
    P: string,
    business: Pick<Business, 'id'>,
    tenant: Pick<Tenant, 'id'>,
    suffix = 'location',
): Promise<Location> {
    return repo.save(
        repo.create({
            businessId: business.id,
            tenantId: tenant.id,
            name: `${P}-${suffix}`,
        }),
    );
}

@Injectable()
export class LocationTestUtil {
    constructor(
        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,

        @InjectRepository(Tenant)
        private readonly tenantRepo: Repository<Tenant>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
    ) {}

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.

    public async seedTenant(P: string): Promise<Tenant> {
        const entity = this.tenantRepo.create({
            name: `${P}-location-tenant`,
            subdomain: `${P}-location-subdomain`,
        });
        return await this.tenantRepo.save(entity);
    }

    /**
     * Seeds `count` locations in one business. Without `business` it seeds
     * one named `${P}-location-business`, so a second call in the same file
     * needs a different `P` (or pass the business in). Delete the returned
     * business after the locations (restrict FK).
     */
    public async seedLocations(
        P: string,
        tenant?: Tenant,
        count = 3,
        business?: Business,
    ): Promise<{ tenant: Tenant; business: Business; locations: Location[] }> {
        const resolvedTenant = tenant ?? (await this.seedTenant(P));
        const resolvedBusiness =
            business ??
            (await seedBusiness(this.businessRepo, P, 'location-business'));

        const locations: Location[] = [];
        for (let i = 0; i < count; i++) {
            const entity = this.locationRepo.create({
                tenant: resolvedTenant,
                businessId: resolvedBusiness.id,
                name: `${P}-location-${i}`,
                address: `${i} Test St`,
                phoneNumber: '555-000-0000',
                email: `${P}-location-${i}@example.com`,
            });
            locations.push(await this.locationRepo.save(entity));
        }
        return {
            tenant: resolvedTenant,
            business: resolvedBusiness,
            locations,
        };
    }
}
