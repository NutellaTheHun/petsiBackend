import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsInt, IsOptional, IsPositive } from 'class-validator';
import { EntityId } from '../../../common/types';
import { Role } from '../../roles/entities/role.entity';
import { User } from '../../users/entities/user.entities';

/**
 * The full user-location assignment, for both `POST` and `PUT`. Every field
 * is required. `version` is required on `PUT` and ignored on `POST`.
 */
export class UserLocationDto {
    @ApiProperty({
        description: 'Id of the User being assigned to the location.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly userId: EntityId<User>;

    @ApiProperty({
        description:
            'Id of the Location the user is assigned to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`).',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly locationId: number;

    @ApiProperty({
        description:
            'Ids of the roles the user holds at this location: the full set (`[]` for none).',
        example: [1, 2],
        type: 'number',
        isArray: true,
    })
    @IsArray()
    @IsInt({ each: true })
    @IsPositive({ each: true })
    @Type(() => Number)
    readonly roleIds: EntityId<Role>[];

    @ApiPropertyOptional({
        description:
            'The version last read. Required on update (a stale value is 409 `VERSION_CONFLICT`); ignored on create.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly version?: number;
}
