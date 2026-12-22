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
import { Roles } from '../../../common/decorators/PublicRole';
import { ROLE_ADMIN, ROLE_MANAGER } from '../../roles/utils/constants';
import { SquareOrderIssueDto } from '../dto/square-order-issue.dto';
import {
    SQUARE_ORDER_ISSUE_STATUSES,
    SquareOrderIssueStatus,
} from '../entities/square-order-issue.entity';
import { SquareOrderIssueService } from '../services/square-order-issue.service';

export const ISSUE_STATUS_ENUM = Object.fromEntries(
    SQUARE_ORDER_ISSUE_STATUSES.map((status) => [status, status]),
) as Record<SquareOrderIssueStatus, SquareOrderIssueStatus>;

/** Order issues are handled by an admin or manager. */
@ApiTags('Square')
@ApiBearerAuth('access-token')
@Roles(ROLE_ADMIN, ROLE_MANAGER)
@ApiForbiddenResponse({
    description: 'Caller is not an admin or manager',
})
@Controller('square/order-issues')
export class SquareOrderIssueController {
    constructor(private readonly issueService: SquareOrderIssueService) {}

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            "Lists the Square orders Petsi couldn't import (admins and managers)",
    })
    @ApiQuery({
        name: 'status',
        required: false,
        enum: SQUARE_ORDER_ISSUE_STATUSES,
        description: 'open (default), resolved or dismissed',
    })
    @ApiOkResponse({ type: [SquareOrderIssueDto] })
    async findAll(
        @Query(
            'status',
            new DefaultValuePipe('open'),
            new ParseEnumPipe(ISSUE_STATUS_ENUM),
        )
        status: SquareOrderIssueStatus,
    ): Promise<SquareOrderIssueDto[]> {
        return this.issueService.findAll(status);
    }

    @Post(':id/retry')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Re-fetches the order from Square and imports it again; success resolves the issue',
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
        description: 'No such issue, or SQUARE_NOT_FOUND',
    })
    async retry(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<SquareOrderIssueDto> {
        return this.issueService.retry(id);
    }

    @Post(':id/dismiss')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Dismisses an issue staff have dealt with outside Petsi',
    })
    @ApiOkResponse({ type: SquareOrderIssueDto })
    @ApiBadRequestResponse({
        description: 'VALIDATION_ERROR: the issue is already resolved',
    })
    @ApiNotFoundResponse({ description: 'No such issue' })
    async dismiss(
        @Param('id', ParseIntPipe) id: number,
    ): Promise<SquareOrderIssueDto> {
        return this.issueService.dismiss(id);
    }
}
