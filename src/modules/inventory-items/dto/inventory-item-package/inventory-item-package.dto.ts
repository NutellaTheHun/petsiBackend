import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';

/**
 * The full InventoryItemPackage, for both `POST` and `PUT`. Every field is required.
 * `version` is required on `PUT` and ignored on `POST`.
 */
export class InventoryItemPackageDto {
    @ApiProperty({
        example: 'Box',
        description: 'Name for InventoryItemPackage entity.',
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
