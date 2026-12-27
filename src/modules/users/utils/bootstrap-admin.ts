import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { CreateUserDto } from '../dto/create-user.dto';
import { User } from '../entities/user.entities';
import { UserService } from '../services/user.service';
import { userToDto } from './entity-transformers/user.dto.transformer';

export interface BootstrapAdminInput {
    username: string;
    /** Needed only when the user doesn't exist yet. Ignored on promotion. */
    password?: string;
}

export type BootstrapAdminOutcome = 'created' | 'promoted' | 'unchanged';

export interface BootstrapAdminResult {
    user: User;
    outcome: BootstrapAdminOutcome;
}

/**
 * Creates `username` holding the `admin` role, or adds `admin` to the
 * existing user's roles. Safe to re-run: a user who already holds `admin` is
 * left as is. The `admin` role row is created first if it's missing (a fresh
 * database).
 *
 * Goes through `UserService`, so passwords are hashed and the validator runs.
 * It runs with no `userId` in the request context, so it's never "the
 * caller" and the admin self-protection rules don't apply. A promotion sends
 * the loaded user's full DTO (`userToDto`, with the loaded version and no
 * password) with `admin` added to `roleIds`, so no other field changes and
 * the stored hash is kept. On `VERSION_CONFLICT` it reloads and retries once.
 */
export async function bootstrapAdmin(
    userService: UserService,
    roleRepo: Repository<Role>,
    requestContext: RequestContextService,
    input: BootstrapAdminInput,
): Promise<BootstrapAdminResult> {
    return requestContext.runWithContext({ userId: undefined }, async () => {
        const adminRole = await ensureAdminRole(roleRepo);
        const existing = await userService.findByName(input.username);

        if (!existing) {
            if (!input.password) {
                throw new Error(
                    `User "${input.username}" doesn't exist, so a password is required to create it.`,
                );
            }
            const user = await userService.create(
                plainToInstance(CreateUserDto, {
                    name: input.username,
                    password: input.password,
                    email: null,
                    roleIds: [adminRole.id],
                }),
            );
            return { user, outcome: 'created' };
        }

        try {
            return await promote(userService, existing, adminRole);
        } catch (err) {
            if (!(err instanceof VersionConflictException)) {
                throw err;
            }
            const reloaded = await userService.findByName(input.username);
            if (!reloaded) {
                throw err;
            }
            return await promote(userService, reloaded, adminRole);
        }
    });
}

async function ensureAdminRole(roleRepo: Repository<Role>): Promise<Role> {
    const found = await roleRepo.findOne({ where: { name: ROLE_ADMIN } });
    return (
        found ?? (await roleRepo.save(roleRepo.create({ name: ROLE_ADMIN })))
    );
}

async function promote(
    userService: UserService,
    existing: User,
    adminRole: Role,
): Promise<BootstrapAdminResult> {
    const roleIds = (existing.roles ?? []).map((role) => role.id);
    if (roleIds.includes(adminRole.id)) {
        return { user: existing, outcome: 'unchanged' };
    }
    const user = await userService.update(
        existing.id,
        userToDto(existing, { roleIds: [...roleIds, adminRole.id] }),
    );
    return { user, outcome: 'promoted' };
}
