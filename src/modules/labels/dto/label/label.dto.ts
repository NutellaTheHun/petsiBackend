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
import { LabelType } from '../../entities/label-type.entity';

/**
 * The full label, for both `POST` and `PUT`. Every field is required.
 * `version` is required on `PUT` and ignored on `POST`.
 */
export class LabelDto {
    @ApiProperty({
        description: 'URL to image on offsite storage.',
        example: 'label/url.com',
    })
    @IsString()
    @IsNotEmpty()
    readonly imageUrl: string;

    @ApiProperty({
        description:
            "Id of MenuItem entity. The label takes the menu item's business.",
        example: 1,
    })
    @IsNumber()
    @IsPositive()
    readonly menuItemId: EntityId<MenuItem>;

    @ApiProperty({
        description: "Id of LabelType entity, in the menu item's business.",
        example: 2,
    })
    @IsNumber()
    @IsPositive()
    readonly labelTypeId: EntityId<LabelType>;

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
