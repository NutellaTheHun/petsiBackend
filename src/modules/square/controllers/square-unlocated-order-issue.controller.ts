import {
    Controller,
    DefaultValuePipe,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseEnumPipe,
    ParseIntPipe,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import {
    ApiBadRequestResponse,
    ApiBearerAuth,
    ApiConflictResponse,
    ApiForbiddenResponse,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiQuery,
    ApiTags,
} from '@nestjs/swagger';
import { OwnerGuard } from '../../../common/guards/owner.guard';
import { SquareOrderIssueDto } from '../dto/square-order-issue.dto';
import {
    SQUARE_ORDER_ISSUE_STATUSES,
    SquareOrderIssueStatus,
} from '../entities/square-order-issue.entity';
import { SquareOrderIssueService } from '../services/square-order-issue.service';
import { ISSUE_STATUS_ENUM } from './square-order-issue.controller';

/**
 * A connection's order issues that have no Petsi location (its Square
 * location isn't mapped), which only the owner can work. Once mapped, a
 * retry gives the issue a location and it moves to the location's queue.
 */
@ApiTags('Square')
@ApiBearerAuth('access-token')
@UseGuards(OwnerGuard)
@ApiForbiddenResponse({ description: 'Caller is not an owner' })
@Controller('square/connections/:connectionId/order-issues')
export class SquareUnlocatedOrderIssueController {
    constructor(private readonly issueService: SquareOrderIssueService) {}

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            "Lists the connection's Square order issues that have no Petsi location (owners)",
    })
    @ApiQuery({
        name: 'status',
        required: false,
        enum: SQUARE_ORDER_ISSUE_STATUSES,
        description: 'open (default), resolved or dismissed',
    })
    @ApiOkResponse({ type: [SquareOrderIssueDto] })
    @ApiNotFoundResponse({ description: 'No such connection' })
    async findAll(
        @Param('connectionId', ParseIntPipe) connectionId: number,
        @Query(
            'status',
            new DefaultValuePipe('open'),
            new ParseEnumPipe(ISSUE_STATUS_ENUM),
        )
        status: SquareOrderIssueStatus,
    ): Promise<SquareOrderIssueDto[]> {
        return this.issueService.findAll(
            { connectionId, unlocated: true },
            status,
        );
    }

    @Post(':id/retry')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Re-fetches the order from Square and imports it again; success resolves the issue, and once its location is mapped it moves to that location (owners)',
    })
    @ApiOkResponse({ type: SquareOrderIssueDto })
    @ApiBadRequestResponse({
        description:
            'VALIDATION_ERROR: the issue is not open, or its reason cannot be retried',
    })
    @ApiConflictResponse({
        description: 'SQUARE_NOT_CONNECTED or SQUARE_REAUTH_REQUIRED',
    })
    @ApiNotFoundResponse({
        description:
            'No such connection, no such unlocated issue on it, or SQUARE_NOT_FOUND',
    })
    async retry(
        @Param('connectionId', ParseIntPipe) connectionId: number,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<SquareOrderIssueDto> {
        return this.issueService.retry({ connectionId, unlocated: true }, id);
    }

    @Post(':id/dismiss')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Dismisses an unlocated issue dealt with outside Petsi (owners)',
    })
    @ApiOkResponse({ type: SquareOrderIssueDto })
    @ApiBadRequestResponse({
        description: 'VALIDATION_ERROR: the issue is already resolved',
    })
    @ApiNotFoundResponse({
        description: 'No such connection, or no such unlocated issue on it',
    })
    async dismiss(
        @Param('connectionId', ParseIntPipe) connectionId: number,
        @Param('id', ParseIntPipe) id: number,
    ): Promise<SquareOrderIssueDto> {
        return this.issueService.dismiss({ connectionId, unlocated: true }, id);
    }
}
