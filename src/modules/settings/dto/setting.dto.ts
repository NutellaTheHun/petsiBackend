import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsDefined,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import { RequiredNullable } from '../../../common/decorators/RequiredNullable';
import { SETTING_KEY_REGISTRY } from '../utils/setting-key.registry';
import { SettingValue } from '../utils/setting-value.util';

/**
 * The full setting, for both `POST` and `PUT`. Every field is required.
 * `businessId` and `name` are the row's identity: required on update too,
 * where an echoed value passes and a changed one is `IMMUTABLE_FIELD` (to move
 * a value to another key or business, create a new row and delete the old
 * one). `version` is required on `PUT` and ignored on `POST`.
 */
export class SettingDto {
    @ApiProperty({
        description:
            'Id of the Business this setting overrides, or `null` for the global default. Required; it never changes after create.',
        example: 1,
        type: 'integer',
        nullable: true,
    })
    @RequiredNullable()
    @IsInt()
    @IsPositive()
    readonly businessId: number | null;

    @ApiProperty({
        enum: Object.keys(SETTING_KEY_REGISTRY),
        description:
            'Setting key. Must be a name registered in the backend SettingKey registry. It never changes after create.',
        example: 'taxRate',
    })
    @IsString()
    @IsNotEmpty()
    @IsIn(Object.keys(SETTING_KEY_REGISTRY))
    readonly name: string;

    @ApiProperty({
        description:
            "Value for the setting. Its type must match the SettingKey registry's declared valueType for `name` (string, number, boolean, or a JSON object/array).",
        example: 0.08,
    })
    @IsDefined()
    readonly value: SettingValue;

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
