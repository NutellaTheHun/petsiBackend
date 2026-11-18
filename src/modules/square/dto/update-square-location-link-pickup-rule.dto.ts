import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, ValidateIf } from 'class-validator';
import {
    SQUARE_PICKUP_HANDLINGS,
    SquarePickupHandling,
} from '../entities/square-location-link.entity';

/**
 * Sets the pickup rule and/or the delivery address override; an omitted
 * field keeps its value. Whether `deliver_to_spot` has an address is checked
 * by `SquareLocationLinkValidator`, not here.
 */
export class UpdateSquareLocationLinkPickupRuleDto {
    @ApiPropertyOptional({
        enum: SQUARE_PICKUP_HANDLINGS,
        example: 'deliver_to_spot',
    })
    @IsOptional()
    @IsIn(SQUARE_PICKUP_HANDLINGS)
    pickupHandling?: SquarePickupHandling;

    @ApiPropertyOptional({
        type: String,
        nullable: true,
        example: '12 Park St, Somerville, 02143',
        description:
            'Destination for deliver_to_spot; null or blank clears it (the synced squareAddress is used)',
    })
    @IsOptional()
    @ValidateIf(
        (dto: UpdateSquareLocationLinkPickupRuleDto) =>
            dto.deliveryAddressOverride !== null,
    )
    @IsString()
    deliveryAddressOverride?: string | null;
}
