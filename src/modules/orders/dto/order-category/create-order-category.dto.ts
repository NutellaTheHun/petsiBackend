import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsPositive, IsString } from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';

export class CreateOrderCategoryDto {
    @ApiProperty({
        description:
            'Id of the Business the category belongs to. Set once on create; it never changes business.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of the OrderCategory entity.',
        example: 'Wholesale',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;
}
