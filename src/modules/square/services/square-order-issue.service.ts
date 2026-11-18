import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SquareNotFoundException } from '../client/square-error-boundary';
import { SquareOrderIssueDto } from '../dto/square-order-issue.dto';
import {
    SQUARE_RETRYABLE_ISSUE_REASONS,
    SquareOrderIssue,
    SquareOrderIssueStatus,
} from '../entities/square-order-issue.entity';
import { SquareConnectionService } from './square-connection.service';
import { SquareLineConversionService } from './square-line-conversion.service';
import { SquareLocationImportService } from './square-location-import.service';
import { SquareOrderIngestService } from './square-order-ingest.service';

/**
 * Where an issue is reached from: a Petsi location (managers there), or a
 * connection's issues that have no Petsi location (the owner).
 */
export type SquareOrderIssueScope =
    | { locationId: number }
    | { connectionId: number; unlocated: true };

/**
 * Staff actions on order issues: list, retry, dismiss. Every method takes a
 * scope. For a location, `RoleGuard` has authorized the caller for the
 * route's `locationId`. For a connection's unlocated issues, `OwnerGuard` has,
 * and an unknown connection is a 404. An issue outside the scope is a 404.
 * Once an unlocated issue gets a location (its Square location is mapped and
 * a retry imports or rejects it again), it leaves the unlocated list and
 * shows in that location's. Issues are written only by
 * `SquareOrderIngestService`.
 */
@Injectable()
export class SquareOrderIssueService {
    constructor(
        @InjectRepository(SquareOrderIssue)
        private readonly issueRepo: Repository<SquareOrderIssue>,
        private readonly importService: SquareLocationImportService,
        private readonly connectionService: SquareConnectionService,
        private readonly ingest: SquareOrderIngestService,
        private readonly lineConversion: SquareLineConversionService,
        private readonly requestContextService: RequestContextService,
    ) {}

    async findAll(
        scope: SquareOrderIssueScope,
        status: SquareOrderIssueStatus,
    ): Promise<SquareOrderIssueDto[]> {
        const issues = await this.issueRepo.find({
            where: { ...(await this.scopeWhere(scope)), status },
            order: { lastAttemptAt: 'DESC', id: 'DESC' },
        });
        return issues.map(toDto);
    }

    /**
     * Re-fetches the order from Square and ingests it as the caller (or, for
     * a rejected pending-line conversion, converts the order's lines again).
     * Success resolves the issue; another rejection keeps it open with the
     * new attempt's detail. Only open, retryable issues can be retried.
     */
    async retry(
        scope: SquareOrderIssueScope,
        id: number,
    ): Promise<SquareOrderIssueDto> {
        const issue = await this.findIssueOrThrow(scope, id);
        const errorMap = new ValidationErrorMap(issue.id);
        if (issue.status !== 'open') {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['status']);
        } else if (!SQUARE_RETRYABLE_ISSUE_REASONS.includes(issue.reason)) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['reason']);
        }
        if (!errorMap.isEmpty()) {
            throw new ValidationException(errorMap);
        }

        // A rejected conversion of pending lines: nothing to fetch from Square
        if (issue.detail?.unresolvedLineIds && issue.orderId != null) {
            await this.lineConversion.convertForOrders(issue.connectionId, [
                issue.orderId,
            ]);
            return toDto(
                await this.issueRepo.findOneByOrFail({ id: issue.id }),
            );
        }

        const connection = await this.importService.requireConnection(
            issue.connectionId,
        );
        const { order } = await this.connectionService.callTenant(
            connection,
            (api) => api.orders.get({ orderId: issue.squareOrderId }),
        );
        if (!order) {
            throw new SquareNotFoundException();
        }
        await this.ingest.ingest(connection, order, {
            actorUserId: this.requestContextService.get<number>('userId'),
        });
        return toDto(await this.issueRepo.findOneByOrFail({ id: issue.id }));
    }

    /** Staff have dealt with it outside Petsi. Dismissing twice is a no-op. */
    async dismiss(
        scope: SquareOrderIssueScope,
        id: number,
    ): Promise<SquareOrderIssueDto> {
        const issue = await this.findIssueOrThrow(scope, id);
        if (issue.status === 'resolved') {
            const errorMap = new ValidationErrorMap(issue.id);
            errorMap.addError('INCONSISTENT_STATE', undefined, ['status']);
            throw new ValidationException(errorMap);
        }
        await this.issueRepo.update({ id: issue.id }, { status: 'dismissed' });
        return toDto(await this.issueRepo.findOneByOrFail({ id: issue.id }));
    }

    private async findIssueOrThrow(
        scope: SquareOrderIssueScope,
        id: number,
    ): Promise<SquareOrderIssue> {
        const issue = await this.issueRepo.findOne({
            where: { ...(await this.scopeWhere(scope)), id },
        });
        if (!issue) {
            throw new NotFoundException();
        }
        return issue;
    }

    /** The scope as a filter; 404s for an unknown connection. */
    private async scopeWhere(
        scope: SquareOrderIssueScope,
    ): Promise<FindOptionsWhere<SquareOrderIssue>> {
        if ('locationId' in scope) {
            return { locationId: scope.locationId };
        }
        await this.connectionService.getById(scope.connectionId);
        return { connectionId: scope.connectionId, locationId: IsNull() };
    }
}

function toDto(issue: SquareOrderIssue): SquareOrderIssueDto {
    return {
        id: issue.id,
        squareOrderId: issue.squareOrderId,
        squareLocationId: issue.squareLocationId,
        locationId: issue.locationId,
        orderId: issue.orderId,
        squareVersion: issue.squareVersion,
        reason: issue.reason,
        detail: issue.detail,
        status: issue.status,
        lastAttemptAt: issue.lastAttemptAt,
        createdAt: issue.createdAt,
    };
}
