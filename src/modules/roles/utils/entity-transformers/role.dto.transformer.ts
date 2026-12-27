import { plainToInstance } from 'class-transformer';
import { RoleDto } from '../../dto/role.dto';
import { Role } from '../../entities/role.entity';

/**
 * The full DTO echoing the role, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function roleToDto(role: Role, merge: Partial<RoleDto> = {}): RoleDto {
    return plainToInstance(RoleDto, {
        name: role.name,
        version: role.version,
        ...merge,
    });
}
