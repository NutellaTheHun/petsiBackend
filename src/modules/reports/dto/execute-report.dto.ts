import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional } from 'class-validator';

export class ExecuteReportDto {
    @ApiPropertyOptional({
        description:
            "Runtime values for the definition's param filters. Two reserved keys scope the run: `locationId` (rows at that location; needs an assignment there) or `businessId` (rows at that business's locations; needs an assignment at one of them). Neither means every row and is owner only. Sending both is a 400.",
        example: { locationId: 1, date: '2025-01-15' },
    })
    @IsObject()
    @IsOptional()
    params?: Record<string, any>;
}
