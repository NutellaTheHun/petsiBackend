import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsPositive, IsString } from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';

export class CreateMenuItemSizeDto {
    @ApiProperty({
        description:
            'Id of the Business the size belongs to. Set once on create; it never changes business.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of MenuItemSize entity.',
        example: 'medium',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;
}
