import { plainToInstance } from 'class-transformer';
import { LocationDto } from '../../dto/location.dto';
import { Location } from '../../entities/location.entity';

/**
 * The full DTO echoing the location, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function locationToDto(
    location: Location,
    merge: Partial<LocationDto> = {},
): LocationDto {
    return plainToInstance(LocationDto, {
        businessId: location.businessId,
        name: location.name,
        address: location.address,
        phoneNumber: location.phoneNumber,
        email: location.email,
        version: location.version,
        ...merge,
    });
}
