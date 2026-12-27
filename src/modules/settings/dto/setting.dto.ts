import { ApiProperty } from '@nestjs/swagger';
import {
    IsDefined,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsPositive,
    IsString,
} from 'class-validator';
import { SETTING_KEY_REGISTRY } from '../utils/setting-key.registry';
import { SettingValue } from '../utils/setting-value.util';

/**
 * The full setting, for `PUT /settings/:id` (the rows are a fixed set, so
 * there's no `POST`). Every field is required. `name` is the row's identity:
 * an echoed value passes and a changed one is `IMMUTABLE_FIELD`. `version` is
 * the one last read; a stale one is 409 `VERSION_CONFLICT`.
 */
export class SettingDto {
    @ApiProperty({
        enum: Object.keys(SETTING_KEY_REGISTRY),
        description:
            'Setting key, one registered in the backend SettingKey registry. It never changes.',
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

    @ApiProperty({
        description:
            'The version last read. A stale value is 409 `VERSION_CONFLICT`.',
        example: 1,
    })
    @IsInt()
    @IsPositive()
    readonly version: number;
}
