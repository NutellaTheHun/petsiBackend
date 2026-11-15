import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsEmail,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import { EntityId } from '../../../common/types';
import { Business } from '../../businesses/entities/business.entity';

export class CreateLocationDto {
    @ApiProperty({
        description:
            'Id of the Business the location belongs to. Set once on create; a location never changes business.',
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

    @ApiPropertyOptional({
        description: 'Street address of the location.',
        example: '1 Broken Dreams Blvd',
        nullable: true,
    })
    @IsString()
    @IsOptional()
    readonly address?: string;

    @ApiPropertyOptional({
        description: 'Contact phone number for the location.',
        example: '555-420-6969',
        nullable: true,
    })
    @IsString()
    @IsOptional()
    readonly phoneNumber?: string;

    @ApiPropertyOptional({
        description: 'Contact email for the location.',
        example: 'downtown@petsi.com',
        nullable: true,
        format: 'email',
    })
    @IsEmail()
    @IsOptional()
    readonly email?: string;
}
