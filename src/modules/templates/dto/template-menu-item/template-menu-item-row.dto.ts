import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import { EntityId } from '../../../../common/types';
import { MenuItem } from '../../../menu-items/entities/menu-item.entity';
import { TemplateMenuItem } from '../../entities/template-menu-item.entity';

/**
 * One row of a template, as a row of the template's `templateMenuItems`
 * array. Without `id` it creates a template item; with `id` it updates that
 * existing item of the template. Every other field is required on every row.
 * A template item takes its template's business.
 */
export class TemplateMenuItemRowDto {
    @ApiPropertyOptional({
        description:
            'Id of an existing template item of this template, to update it. Omit to create a new template item. Not allowed when creating the template.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly id?: EntityId<TemplateMenuItem>;

    @ApiProperty({
        description:
            "Name printed on the baking list for the menu item. Unique among the template items of the template's business.",
        example: 'CBP',
    })
    @IsString()
    @IsNotEmpty()
    readonly displayName: string;

    @ApiProperty({
        description:
            'The 1-based row position of the item on the template. Unique within the template.',
        example: 1,
    })
    @IsNumber()
    readonly tablePosIndex: number;

    @ApiProperty({
        description:
            "Id of the MenuItem shown on the row, in the template's business. Unique within the template.",
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly menuItemId: EntityId<MenuItem>;
}

export const TEMPLATE_MENU_ITEMS_DESCRIPTION =
    "The full set of the template's rows. A row without `id` creates a template item; a row with `id` updates that template item of this template (every field is required either way). Existing template items missing from the array are deleted, `[]` deletes all of them, and omitting `templateMenuItems` (update) leaves them unchanged.";
