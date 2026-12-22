import { ApiProperty } from '@nestjs/swagger';

/** Variation and modifier link counts. */
export class SquareLinkCountsDto {
    @ApiProperty({ example: 4 })
    readonly variations: number;

    @ApiProperty({ example: 0 })
    readonly modifiers: number;
}

/** What needs a person on one Square connection's catalog. */
export class SquareConnectionAttentionDto {
    @ApiProperty({ example: 1 })
    readonly connectionId: number;

    @ApiProperty({
        type: SquareLinkCountsDto,
        description: 'Enabled, live links that have no Petsi mapping yet',
    })
    readonly unmappedLinks: SquareLinkCountsDto;

    @ApiProperty({
        type: SquareLinkCountsDto,
        description: 'Live links nobody has reviewed yet',
    })
    readonly unreviewedLinks: SquareLinkCountsDto;
}

/** The attention queue's counts. */
export class SquareAttentionDto {
    @ApiProperty({
        example: 2,
        description:
            'Pending unresolved Square lines, listed at GET /square/unresolved-lines',
    })
    readonly pendingLines: number;

    @ApiProperty({
        example: 1,
        description:
            'Open Square order issues, listed at GET /square/order-issues',
    })
    readonly openIssues: number;

    @ApiProperty({
        type: [SquareConnectionAttentionDto],
        description: 'Every Square connection (at most one), in id order',
    })
    readonly connections: SquareConnectionAttentionDto[];
}
