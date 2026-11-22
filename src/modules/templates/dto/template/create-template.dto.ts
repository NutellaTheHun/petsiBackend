import { ApiProperty } from '@nestjs/swagger';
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
import {
    TEMPLATE_MENU_ITEMS_DESCRIPTION,
    TemplateMenuItemRowDto,
} from '../template-menu-item/template-menu-item-row.dto';

export class CreateTemplateDto {
    @ApiProperty({
        description:
            'Id of the Business the template belongs to. Set once on create; it never changes business. Its template items take the same business.',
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

    @ApiProperty({
        description: TEMPLATE_MENU_ITEMS_DESCRIPTION,
        type: [TemplateMenuItemRowDto],
        example: [
            { displayName: 'CLAPPLE', menuItemId: 2, tablePosIndex: 1 },
            { displayName: 'MIX', menuItemId: 4, tablePosIndex: 2 },
        ],
    })
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => TemplateMenuItemRowDto)
    readonly templateMenuItems: TemplateMenuItemRowDto[];
}
