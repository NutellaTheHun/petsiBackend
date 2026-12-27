import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import {
    ApiBearerAuth,
    ApiOkResponse,
    ApiOperation,
    ApiTags,
} from '@nestjs/swagger';
import { SquareAttentionDto } from '../dto/square-attention.dto';
import { SquareAttentionService } from '../services/square-attention.service';

/**
 * Readable by anyone who can read orders (no role required, like
 * `GET /orders`).
 */
@ApiTags('Square')
@ApiBearerAuth('access-token')
@Controller('square/attention')
export class SquareAttentionController {
    constructor(private readonly attentionService: SquareAttentionService) {}

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Counts of pending Square lines and open issues, and of unmapped and unreviewed links',
    })
    @ApiOkResponse({ type: SquareAttentionDto })
    async get(): Promise<SquareAttentionDto> {
        return this.attentionService.get();
    }
}
