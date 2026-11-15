import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class CreateBusinessDto {
    @ApiProperty({
        description: 'Unique name of the Business.',
        example: 'Petsi Pies',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;
}
