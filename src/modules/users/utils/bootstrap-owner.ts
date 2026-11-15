import { RequestContextService } from '../../request-context/RequestContextService';
import { User } from '../entities/user.entities';
import { UserService } from '../services/user.service';

export interface BootstrapOwnerInput {
    username: string;
    /** Needed only when the user doesn't exist yet. Ignored on promotion. */
    password?: string;
    /**
     * The tenant the user lives in. Goes away with tenancy (stage 7), after
     * which a username alone identifies the user.
     */
    tenantId: number;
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
 * promotion sends only the stored name and email plus the flag, so no other
 * field changes and the change detector short-circuits an existing owner.
 */
export async function bootstrapOwner(
    userService: UserService,
    requestContext: RequestContextService,
    input: BootstrapOwnerInput,
): Promise<BootstrapOwnerResult> {
    return requestContext.runWithContext(
        { tenantId: input.tenantId, isOwner: true },
        async () => {
            const existing = await userService.findByName(input.username);

            if (!existing) {
                if (!input.password) {
                    throw new Error(
                        `User "${input.username}" doesn't exist, so a password is required to create it.`,
                    );
                }
                const user = await userService.create({
                    name: input.username,
                    password: input.password,
                    isOwner: true,
                });
                return { user, outcome: 'created' };
            }

            if (existing.isOwner) {
                return { user: existing, outcome: 'unchanged' };
            }

            const user = await userService.update(existing.id, {
                name: existing.name,
                email: existing.email,
                isOwner: true,
            });
            return { user, outcome: 'promoted' };
        },
    );
}
