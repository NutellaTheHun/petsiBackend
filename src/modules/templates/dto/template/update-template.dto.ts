import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsNotEmpty,
    IsOptional,
    IsString,
    ValidateNested,
} from 'class-validator';
import {
    TEMPLATE_MENU_ITEMS_DESCRIPTION,
    TemplateMenuItemRowDto,
} from '../template-menu-item/template-menu-item-row.dto';

export class UpdateTemplateDto {
    @ApiProperty({
        description: 'Name of the Template entity.',
        example: 'Spring Pastries',
    })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiPropertyOptional({
        description: TEMPLATE_MENU_ITEMS_DESCRIPTION,
        type: [TemplateMenuItemRowDto],
        example: [
            { id: 3, displayName: 'MIX', menuItemId: 4, tablePosIndex: 1 },
            { displayName: 'CLAPPLE', menuItemId: 2, tablePosIndex: 2 },
        ],
    })
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => TemplateMenuItemRowDto)
    readonly templateMenuItems?: TemplateMenuItemRowDto[];
}
