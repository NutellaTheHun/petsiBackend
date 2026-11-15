import { Repository } from 'typeorm';
import { Business } from '../entities/business.entity';

/**
 * Shared spec seed helper: saves a business named `${P}-${suffix}` and
 * returns it. It registers no cleanup; the caller deletes it by id, last,
 * since every foreign key to Business restricts deletes. Pass a distinct
 * `suffix` to seed a second business in the same file.
 */
export async function seedBusiness(
    repo: Repository<Business>,
    P: string,
    suffix = 'business',
): Promise<Business> {
    return repo.save(repo.create({ name: `${P}-${suffix}` }));
}

/**
 * Idempotent: returns the business named `name`, creating it if missing. For
 * the seed and the shared fixture locations that test utils reuse across
 * runs by fixed name; atomic specs use {@link seedBusiness} instead.
 */
export async function ensureBusiness(
    repo: Repository<Business>,
    name: string,
): Promise<Business> {
    return (
        (await repo.findOne({ where: { name } })) ??
        (await repo.save(repo.create({ name })))
    );
}
