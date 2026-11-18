import { ApiProperty } from '@nestjs/swagger';
import {
    SQUARE_PICKUP_HANDLINGS,
    SquarePickupHandling,
} from '../entities/square-location-link.entity';

/** A Square location and how the owner has mapped it. */
export class SquareLocationLinkDto {
    @ApiProperty({ example: 1 })
    id: number;

    @ApiProperty({ example: 'L8ZJ1S4ABCDEF' })
    squareLocationId: string;

    @ApiProperty({ example: 'Petsi Pies Somerville' })
    squareName: string;

    @ApiProperty({
        type: String,
        nullable: true,
        example: 'ACTIVE',
        description: "Square's location status (ACTIVE / INACTIVE)",
    })
    squareStatus: string | null;

    @ApiProperty({
        type: String,
        nullable: true,
        example: 'America/New_York',
    })
    timezone: string | null;

    @ApiProperty({
        type: String,
        nullable: true,
        example: '12 Park St, Somerville, 02143',
        description: "The Square location's address, from the last sync",
    })
    squareAddress: string | null;

    @ApiProperty({
        enum: SQUARE_PICKUP_HANDLINGS,
        example: 'as_is',
        description:
            'as_is imports Square pickups as pickups; deliver_to_spot imports them as deliveries to deliveryAddressOverride ?? squareAddress',
    })
    pickupHandling: SquarePickupHandling;

    @ApiProperty({
        type: String,
        nullable: true,
        example: null,
        description:
            'Replaces squareAddress as the deliver_to_spot destination; null uses squareAddress',
    })
    deliveryAddressOverride: string | null;

    @ApiProperty({
        example: false,
        description: "Whether this location's orders are imported",
    })
    enabled: boolean;

    @ApiProperty({
        type: Number,
        nullable: true,
        example: 3,
        description: 'The Petsi location it maps to, or null when unmapped',
    })
    locationId: number | null;
}

/**
 * Informational notes on a successful link write. `pickup_rule_new_orders_only`:
 * the link is enabled and its pickup rule or destination changed, which only
 * affects orders first imported from now on.
 */
export const SQUARE_LOCATION_LINK_WARNINGS = [
    'pickup_rule_new_orders_only',
] as const;

export type SquareLocationLinkWarning =
    (typeof SQUARE_LOCATION_LINK_WARNINGS)[number];

export class SquareLocationLinkPickupRuleResultDto {
    @ApiProperty({ type: SquareLocationLinkDto })
    link: SquareLocationLinkDto;

    @ApiProperty({
        enum: SQUARE_LOCATION_LINK_WARNINGS,
        isArray: true,
        example: ['pickup_rule_new_orders_only'],
    })
    warnings: SquareLocationLinkWarning[];
}
