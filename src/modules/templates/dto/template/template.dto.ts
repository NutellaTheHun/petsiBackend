import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsDefined,
    IsInt,
    IsNotEmpty,
    IsOptional,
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

/**
 * The full template, for both `POST` and `PUT`. Every field is required, and
 * `templateMenuItems` is the full set. `version` is required on `PUT` and
 * ignored on `POST`.
 */
export class TemplateDto {
    @ApiProperty({
        description:
            'Id of the Business the template belongs to. Required on create and update; it never changes (a different value on update is `IMMUTABLE_FIELD`). Its template items take the same business.',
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
        description: `${TEMPLATE_MENU_ITEMS_DESCRIPTION} On create, rows have no \`id\`.`,
        type: [TemplateMenuItemRowDto],
        example: [
            { id: 3, displayName: 'CLAPPLE', menuItemId: 2, tablePosIndex: 1 },
            { displayName: 'MIX', menuItemId: 4, tablePosIndex: 2 },
        ],
    })
    @IsDefined()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => TemplateMenuItemRowDto)
    readonly templateMenuItems: TemplateMenuItemRowDto[];

    @ApiPropertyOptional({
        description:
            'The version last read. Required on update (a stale value is 409 `VERSION_CONFLICT`); ignored on create.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly version?: number;
}
