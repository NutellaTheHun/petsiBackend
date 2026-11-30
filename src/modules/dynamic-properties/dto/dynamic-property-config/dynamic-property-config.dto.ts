import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsEnum,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import { RequiredNullable } from '../../../../common/decorators/RequiredNullable';
import {
    HolderEntityType,
    ValueType,
} from '../../entities/dynamic-property-config.entity';

/**
 * The full dynamic-property config, for both `POST` and `PUT`. Every field is
 * required; nullable fields take `null` to clear. `version` is required on
 * `PUT` and ignored on `POST`.
 */
export class DynamicPropertyConfigDto {
    @ApiProperty({ enum: HolderEntityType })
    @IsEnum(HolderEntityType)
    @IsNotEmpty()
    readonly holderEntityType: HolderEntityType;

    @ApiProperty({
        description:
            'Id of the menu item category the config is limited to. Required; `null` for every category.',
        nullable: true,
        type: 'integer',
    })
    @RequiredNullable()
    @IsInt()
    @IsPositive()
    readonly holderCategoryId: number | null;

    @ApiProperty()
    @IsString()
    @IsNotEmpty()
    readonly propertyName: string;

    @ApiProperty({ enum: ValueType })
    @IsEnum(ValueType)
    @IsNotEmpty()
    readonly valueType: ValueType;

    @ApiProperty({
        description:
            'Entity type a reference value points at. Required; `null` for none. Must be non-null when `valueType` is `entityReference` (`MISSING_PROPERTY`).',
        nullable: true,
        type: 'string',
    })
    @RequiredNullable()
    @IsString()
    @IsNotEmpty()
    readonly valueEntityType: string | null;

    @ApiProperty({
        description:
            'Id of the menu item category a referenced menu item must belong to. Required; `null` for any.',
        nullable: true,
        type: 'integer',
    })
    @RequiredNullable()
    @IsInt()
    @IsPositive()
    readonly valueEntityCategoryId: number | null;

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
