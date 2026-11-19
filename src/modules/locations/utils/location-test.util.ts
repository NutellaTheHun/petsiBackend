import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Like, Repository } from 'typeorm';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../entities/location.entity';

/** Name suffix of the business `seedLocations` creates when given none. */
const SEEDED_BUSINESS_SUFFIX = 'location-business';

/**
 * Shared spec seed helper: saves a location named `${P}-${suffix}` in
 * `business` and returns it. It registers no cleanup; the caller deletes the
 * location before the business (the business FK restricts deletes).
 */
export async function seedLocation(
    repo: Repository<Location>,
    P: string,
    business: Pick<Business, 'id'>,
    suffix = 'location',
): Promise<Location> {
    return repo.save(
        repo.create({
            businessId: business.id,
            name: `${P}-${suffix}`,
        }),
    );
}

@Injectable()
export class LocationTestUtil {
    constructor(
        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
    ) {}

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.

    /**
     * Seeds `count` locations in one business. Without `business` it seeds
     * one named `${P}-location-business`, so a second call in the same file
     * needs a different `P` (or pass the business in). `deleteLocations`
     * deletes that seeded business once it is empty; a business passed in is
     * the caller's to delete, after the locations (restrict FK).
     */
    public async seedLocations(
        P: string,
        count = 3,
        business?: Business,
    ): Promise<{ business: Business; locations: Location[] }> {
        const resolvedBusiness =
            business ??
            (await seedBusiness(this.businessRepo, P, SEEDED_BUSINESS_SUFFIX));

        const locations: Location[] = [];
        for (let i = 0; i < count; i++) {
            const entity = this.locationRepo.create({
                businessId: resolvedBusiness.id,
                name: `${P}-location-${i}`,
                address: `${i} Test St`,
                phoneNumber: '555-000-0000',
                email: `${P}-location-${i}@example.com`,
            });
            locations.push(await this.locationRepo.save(entity));
        }
        return { business: resolvedBusiness, locations };
    }

    /**
     * Deletes `locations`, plus any other location in their businesses whose
     * name starts with `P` (e.g. one a test created through
     * `LocationService`), then each business `seedLocations` created for
     * them that is left empty. Delete the locations' own rows (orders,
     * Square links) first, and a business you passed to `seedLocations`
     * after.
     */
    public async deleteLocations(
        P: string,
        locations: Pick<Location, 'id'>[],
    ): Promise<void> {
        if (locations.length === 0) {
            return;
        }
        const rows = await this.locationRepo.find({
            select: { id: true, businessId: true },
            where: { id: In(locations.map((l) => l.id)) },
        });
        if (rows.length === 0) {
            return;
        }
        const businessIds = [...new Set(rows.map((l) => l.businessId))];
        await this.locationRepo.delete({ id: In(rows.map((l) => l.id)) });
        await this.locationRepo.delete({
            businessId: In(businessIds),
            name: Like(`${P}%`),
        });
        for (const businessId of businessIds) {
            if ((await this.locationRepo.countBy({ businessId })) === 0) {
                await this.businessRepo.delete({
                    id: businessId,
                    name: Like(`%-${SEEDED_BUSINESS_SUFFIX}`),
                });
            }
        }
    }
}
