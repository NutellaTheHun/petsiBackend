import { ApiProperty } from '@nestjs/swagger';

/** Where a Square order came from, shown as "via <Square location>". */
export class OrderSquareSourceDto {
    @ApiProperty({
        description: 'Name of the Square location the order was placed at.',
        example: 'Chill on Park',
    })
    readonly squareLocationName: string;

    @ApiProperty({
        description:
            "True when a Square pickup was imported as a delivery (the location link's pickup rule at first import).",
        example: true,
    })
    readonly convertedFromPickup: boolean;
}
