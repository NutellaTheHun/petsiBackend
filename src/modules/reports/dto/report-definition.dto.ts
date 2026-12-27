import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    IsArray,
    IsBoolean,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsPositive,
    IsString,
} from 'class-validator';
import {
    JsonReportParam,
    JsonReportSection,
    ReportVisibility,
} from '../entities/report-definition.entity';

/**
 * The full report definition, for both `POST` and `PUT`. Every field is
 * required (a missing one is 400 `INVALID_REQUEST`). `version` is required on
 * `PUT` (a stale value is 409 `VERSION_CONFLICT`) and ignored on `POST`.
 */
export class ReportDefinitionDto {
    @ApiProperty({ example: 'Daily sales' })
    @IsString()
    @IsNotEmpty()
    readonly name: string;

    @ApiProperty({ enum: ['management', 'staff'] })
    @IsIn(['management', 'staff'])
    readonly visibility: ReportVisibility;

    @ApiProperty({ example: true })
    @IsBoolean()
    readonly showHeader: boolean;

    @ApiProperty({ type: 'array', items: { type: 'object' } })
    @IsArray()
    readonly params: JsonReportParam[];

    @ApiProperty({ type: 'array', items: { type: 'object' } })
    @IsArray()
    readonly sections: JsonReportSection[];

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
