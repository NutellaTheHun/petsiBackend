import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsInt,
    IsNotEmpty,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { Business } from '../../../businesses/entities/business.entity';
import { NestedCreateTemplateMenuItemDto } from '../template-menu-item/nested-create-template-menu-item.dto';

export class CreateTemplateDto {
    @ApiProperty({
        description:
            'Id of the Business the template belongs to. Set once on create; it never changes business.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly businessId: EntityId<Business>;

    @ApiProperty({
        description: 'Name of the Template entity.',
        example: 'Summer Pies',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiPropertyOptional({
        description: 'TODO',
        type: [NestedCreateTemplateMenuItemDto],
        example: [
            {
                createId: 'c1',
                displayName: 'CLAPPLE',
                menuItemId: 2,
                tablePosIndex: 0,
            },
            {
                createId: 'c3',
                displayName: 'MIX',
                menuItemId: 4,
                tablePosIndex: 1,
            },
        ],
    })
    @IsArray()
    @IsNotEmpty()
    @ValidateNested({ each: true })
    @Type(() => NestedCreateTemplateMenuItemDto)
    readonly templateMenuItems: NestedCreateTemplateMenuItemDto[];
}
