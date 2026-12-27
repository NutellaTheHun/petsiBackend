import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsPositive, IsString } from 'class-validator';
import { RequiredNullable } from '../../../../common/decorators/RequiredNullable';

/**
 * One dynamic property value of a menu item, as an entry of its
 * `dynamicProperties` array. Keyed by `configId` (no row id).
 */
export class DynamicPropertyValueDto {
    @ApiProperty({ description: 'ID of the DynamicPropertyConfig', example: 1 })
    @IsNumber()
    @IsPositive()
    @IsNotEmpty()
    readonly configId: number;

    @ApiProperty({
        description:
            'Value to store. Required; `null` stores no value (same as leaving the entry out).',
        example: '42',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly value: string | null;
}

export const DYNAMIC_PROPERTIES_DESCRIPTION =
    "The full set of the menu item's dynamic property values, one entry per config. An entry with a value creates or updates that config's value; a config left out (or sent with `value: null`) has its value deleted, and `[]` deletes all of them. The array is required.";
