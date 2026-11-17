import { ApiProperty } from '@nestjs/swagger';
import {
    SQUARE_CONNECTION_STATUSES,
    SquareConnectionStatus,
} from '../entities/square-connection.entity';

/** One business's Square connection as the settings screen sees it. No tokens. */
export class SquareConnectionDto {
    @ApiProperty({ example: 1, description: 'The connection id' })
    id: number;

    @ApiProperty({
        example: 1,
        description: 'The Petsi business this Square account belongs to',
    })
    businessId: number;

    @ApiProperty({
        example: 'Petsi Pies',
        description: 'Name of the Petsi business',
    })
    businessName: string;

    @ApiProperty({
        type: String,
        nullable: true,
        example: "Petsi's Pies",
        description:
            'The business name on the Square account, if Square returned one',
    })
    merchantName: string | null;

    @ApiProperty({
        enum: SQUARE_CONNECTION_STATUSES,
        enumName: 'SquareConnectionStatus',
        example: 'connected',
    })
    status: SquareConnectionStatus;

    @ApiProperty({
        type: Number,
        nullable: true,
        example: 3,
        description:
            'The order category stamped on orders imported from Square, or null',
    })
    defaultOrderCategoryId: number | null;
}
