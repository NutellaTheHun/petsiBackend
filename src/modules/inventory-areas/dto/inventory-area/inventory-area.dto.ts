import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';

/**
 * The full inventory area, for both `POST` and `PUT`. Every field is
 * required. `version` is required on `PUT` and ignored on `POST`.
 */
export class InventoryAreaDto {
    @ApiProperty({
        description: 'Name of the inventory area, unique among areas.',
        example: 'Dry Storage',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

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
