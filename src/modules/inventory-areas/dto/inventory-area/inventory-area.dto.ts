import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Location } from '../../../locations/entities/location.entity';

/**
 * The full inventory area, for both `POST` and `PUT`. Every field is
 * required. `version` is required on `PUT` and ignored on `POST`.
 */
export class InventoryAreaDto {
    @ApiProperty({
        description:
            'Id of the Location this area belongs to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`).',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly locationId: EntityId<Location>;

    @ApiProperty({
        description: 'Name of the inventory area.',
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
