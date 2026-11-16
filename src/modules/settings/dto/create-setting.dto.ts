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
import { SETTING_KEY_REGISTRY } from '../utils/setting-key.registry';
import { SettingValue } from '../utils/setting-value.util';

export class CreateSettingDto {
    @ApiPropertyOptional({
        description:
            'Id of the Business this setting overrides. Omit to write the global default.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly businessId?: number;

    @ApiProperty({
        enum: Object.keys(SETTING_KEY_REGISTRY),
        description:
            'Setting key. Must be a name registered in the backend SettingKey registry.',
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
}
