import { plainToInstance } from 'class-transformer';
import { BusinessDto } from '../../dto/business.dto';
import { Business } from '../../entities/business.entity';

/**
 * The full DTO echoing the business, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function businessToDto(
    business: Business,
    merge: Partial<BusinessDto> = {},
): BusinessDto {
    return plainToInstance(BusinessDto, {
        name: business.name,
        version: business.version,
        ...merge,
    });
}
