import { Repository } from 'typeorm';
import { hashPassword } from '../../auth/utils/hash';
import { User } from '../../users/entities/user.entities';

/** A bcrypt hash starts with `$2a$`, `$2b$` or `$2y$`. */
const isBcryptHash = (value: string): boolean => /^\$2[aby]\$/.test(value);

/**
 * Finds the seed user `name`, or creates it with `password` hashed.
 *
 * An existing user whose stored password isn't a bcrypt hash (seeded before
 * the seed hashed passwords) gets `password` hashed and saved, so it can log
 * in. An existing hashed password is left alone, so re-running the seed
 * writes nothing.
 */
export async function ensureSeedUser(
    userRepo: Repository<User>,
    name: string,
    password: string,
): Promise<User> {
    const existing = await userRepo.findOne({ where: { name } });
    if (!existing) {
        return userRepo.save({ name, password: await hashPassword(password) });
    }
    if (!isBcryptHash(existing.password)) {
        existing.password = await hashPassword(password);
        return userRepo.save(existing);
    }
    return existing;
}
