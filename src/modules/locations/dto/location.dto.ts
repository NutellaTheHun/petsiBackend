import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsEmail,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import { RequiredNullable } from '../../../common/decorators/RequiredNullable';
import { EntityId } from '../../../common/types';
import { Business } from '../../businesses/entities/business.entity';

/**
 * The full location, for both `POST` and `PUT`. Every field is required;
 * nullable fields take `null` to clear. `version` is required on `PUT` and
 * ignored on `POST`.
 */
export class LocationDto {
    @ApiProperty({
        description:
            'Id of the Business the location belongs to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`).',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of the Location entity.',
        example: 'Downtown',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        description:
            'Street address of the location. Required; `null` for none.',
        example: '1 Broken Dreams Blvd',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly address: string | null;

    @ApiProperty({
        description:
            'Contact phone number for the location. Required; `null` for none.',
        example: '555-420-6969',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly phoneNumber: string | null;

    @ApiProperty({
        description:
            'Contact email for the location. Required; `null` for none.',
        example: 'downtown@petsi.com',
        type: 'string',
        nullable: true,
        format: 'email',
    })
    @RequiredNullable()
    @IsEmail()
    readonly email: string | null;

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
