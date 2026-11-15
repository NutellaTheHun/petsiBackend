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
