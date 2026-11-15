import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsPositive, IsString } from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';

export class CreateInventoryItemPackageDto {
    @ApiProperty({
        description:
            'Id of the Business the package belongs to. Set once on create; it never changes business.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        example: 'Box',
        description: 'Name for InventoryItemPackage entity.',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;
}
