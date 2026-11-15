import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsPositive } from 'class-validator';

/**
 * Body of "create a Petsi location from a Square location". Interim: once the
 * Square connection hangs off a Business (brief 2), the business comes from
 * the connection and this body goes away.
 */
export class CreateSquareLocationLinkLocationDto {
    @ApiProperty({
        example: 1,
        description: 'Business the new Petsi location belongs to',
    })
    @IsInt()
    @IsPositive()
    businessId: number;
}
