import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional } from 'class-validator';

export class ExecuteReportDto {
    @ApiPropertyOptional({
        description:
            "Runtime values for the definition's param filters. No key is reserved; every run reads all data.",
        example: { date: '2025-01-15' },
    })
    @IsObject()
    @IsOptional()
    params?: Record<string, any>;
}
