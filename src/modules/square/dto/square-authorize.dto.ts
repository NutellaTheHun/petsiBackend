import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsPositive } from 'class-validator';

export class SquareAuthorizeDto {
    @ApiProperty({
        example: 1,
        description: 'The business to connect a Square account to',
    })
    @IsInt()
    @IsPositive()
    businessId: number;
}
