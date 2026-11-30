import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsBoolean,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
    ValidateIf,
} from 'class-validator';
import { RequiredNullable } from '../../../common/decorators/RequiredNullable';

/**
 * The full user, for `PUT`. Every field is required except `password` and
 * `version`. `password` is write-only: leaving it out keeps the stored hash,
 * and a sent value is hashed and saved. `version` is required on `PUT` and
 * ignored on `POST`. `CreateUserDto` is the one subclass, making `password`
 * required.
 */
export class UserDto {
    @ApiProperty({ description: 'Unique username', example: 'jsmith123' })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiPropertyOptional({
        description:
            'Write-only. On update, omit it to keep the current password; a value replaces it. Never returned.',
        example: 'strongPassword1234',
    })
    // Optional only here: `CreateUserDto` sets the static `passwordRequired`.
    // A subclass can't undo a parent `@IsOptional()`, since class-validator
    // merges inherited constraints.
    @ValidateIf(
        (dto: UserDto, value: unknown) =>
            value !== undefined ||
            (dto.constructor as typeof UserDto).passwordRequired,
    )
    @IsString()
    @IsNotEmpty()
    readonly password?: string;

    @ApiProperty({
        description: 'Unique email address, or null',
        example: 'jjsmithy@email.com',
        type: 'string',
        format: 'email',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly email: string | null;

    @ApiProperty({
        description:
            'Marks the owner: access to every location and every role-gated route without a per-location UserLocation assignment. Anyone may echo the current value; only an owner may change it.',
        example: false,
    })
    @IsBoolean()
    readonly isOwner: boolean;

    @ApiPropertyOptional({
        description:
            'The version last read. Required on update (a stale value is 409 `VERSION_CONFLICT`); ignored on create.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly version?: number;

    /** Whether `password` must be sent. Only `CreateUserDto` says yes. */
    static readonly passwordRequired: boolean = false;
}
