import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';

/**
 * The full label type, for both `POST` and `PUT`. Every field is required.
 * `version` is required on `PUT` and ignored on `POST`.
 */
export class LabelTypeDto {
    @ApiProperty({
        description: 'Name of the LabelType entity.',
        example: '4x2',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        description: 'The length of the label type in hundreths of an inch',
        example: 400,
    })
    @IsNumber()
    readonly length: number;

    @ApiProperty({
        description: 'The width of the label type in hundreths of an inch',
        example: 200,
    })
    @IsNumber()
    readonly width: number;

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
