import { plainToInstance } from 'class-transformer';
import { UserDto } from '../../dto/user.dto';
import { User } from '../../entities/user.entities';

/**
 * The full DTO echoing the user, `version` included. The password is never
 * included, so an update built from it keeps the stored hash. `merge`
 * replaces fields (pass `password` to set a new one). Internal callers and
 * specs build full requests through this.
 */
export function userToDto(user: User, merge: Partial<UserDto> = {}): UserDto {
    return plainToInstance(UserDto, {
        name: user.name,
        email: user.email ?? null,
        isOwner: user.isOwner,
        version: user.version,
        ...merge,
    });
}
