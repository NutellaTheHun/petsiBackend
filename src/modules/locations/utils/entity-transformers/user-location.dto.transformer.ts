import { plainToInstance } from 'class-transformer';
import { UserLocationDto } from '../../dto/user-location.dto';
import { UserLocation } from '../../entities/user-location.entity';

/**
 * The full DTO echoing the assignment, `version` included (`user` and
 * `roles` must be loaded). `merge` replaces fields. Internal callers and
 * specs build full requests through this.
 */
export function userLocationToDto(
    userLocation: UserLocation,
    merge: Partial<UserLocationDto> = {},
): UserLocationDto {
    return plainToInstance(UserLocationDto, {
        userId: userLocation.user.id,
        locationId: userLocation.locationId,
        roleIds: userLocation.roles.map((role) => role.id),
        version: userLocation.version,
        ...merge,
    });
}
