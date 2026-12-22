import { plainToInstance } from 'class-transformer';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateUserDto } from '../dto/create-user.dto';
import { User } from '../entities/user.entities';
import { UserService } from '../services/user.service';
import { userToDto } from './entity-transformers/user.dto.transformer';

export interface BootstrapOwnerInput {
    username: string;
    /** Needed only when the user doesn't exist yet. Ignored on promotion. */
    password?: string;
}

export type BootstrapOwnerOutcome = 'created' | 'promoted' | 'unchanged';

export interface BootstrapOwnerResult {
    user: User;
    outcome: BootstrapOwnerOutcome;
}

/**
 * Creates `username` as an owner, or promotes the existing user to owner.
 * Safe to re-run: an existing owner is left as is.
 *
 * Goes through `UserService`, so passwords are hashed and the validator runs.
 * It runs as an owner (`isOwner: true` in the request context), because only
 * an owner may set the flag (`UserValidator.enforceOwnerFlagRules`). A
 * promotion sends the loaded user's full DTO (`userToDto`, with the loaded
 * version and no password) with `isOwner: true`, so no other field changes
 * and the stored hash is kept. On `VERSION_CONFLICT` it reloads and retries
 * once.
 */
export async function bootstrapOwner(
    userService: UserService,
    requestContext: RequestContextService,
    input: BootstrapOwnerInput,
): Promise<BootstrapOwnerResult> {
    return requestContext.runWithContext({ isOwner: true }, async () => {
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
                    isOwner: true,
                    roleIds: [],
                }),
            );
            return { user, outcome: 'created' };
        }

        try {
            return await promote(userService, existing);
        } catch (err) {
            if (!(err instanceof VersionConflictException)) {
                throw err;
            }
            const reloaded = await userService.findByName(input.username);
            if (!reloaded) {
                throw err;
            }
            return await promote(userService, reloaded);
        }
    });
}

async function promote(
    userService: UserService,
    existing: User,
): Promise<BootstrapOwnerResult> {
    if (existing.isOwner) {
        return { user: existing, outcome: 'unchanged' };
    }
    const user = await userService.update(
        existing.id,
        userToDto(existing, { isOwner: true }),
    );
    return { user, outcome: 'promoted' };
}
