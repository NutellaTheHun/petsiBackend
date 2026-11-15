import { ApiProperty } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsPositive,
    IsString,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';

export class CreateLabelTypeDto {
    @ApiProperty({
        description:
            'Id of the Business the label type belongs to. Set once on create; it never changes business.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of the LabelType entity.',
        example: '4x2',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({
        description: 'The length of the label type in hundreths of an inch',
        example: 400,
    })
    @IsNumber()
    @IsNotEmpty()
    readonly length: number;

    @ApiProperty({
        description: 'The length of the label type in hundreths of an inch',
        example: 200,
    })
    @IsNumber()
    @IsNotEmpty()
    readonly width: number;
}
