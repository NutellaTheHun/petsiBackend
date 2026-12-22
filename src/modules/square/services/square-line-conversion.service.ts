import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Square } from 'square';
import { EntityManager, In, Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { ValidationException } from '../../../common/validation/validation-exception';
import { OrderMenuItem } from '../../orders/entities/order-menu-item.entity';
import { Order } from '../../orders/entities/order.entity';
import { OrderWriteHooks } from '../../orders/services/order-write-hooks.service';
import { OrderService } from '../../orders/services/order.service';
import { orderMenuItemToRowDto } from '../../orders/utils/entity-transformers/order-menu-item.dto.transformer';
import { orderToDto } from '../../orders/utils/entity-transformers/order.dto.transformer';
import { ORDER_STATUSES } from '../../orders/utils/order-statuses';
import { RequestContextService } from '../../request-context/RequestContextService';
import { runAsSquareSystemWriter } from '../utils/square-system-writer-context';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareOrderLink } from '../entities/square-order-link.entity';
import {
    SquareUnresolvedLine,
    SquareUnresolvedLineReason,
} from '../entities/square-unresolved-line.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import {
    PlannedSquareLine,
    placeSquareLine,
    SquareLineMappingInput,
} from '../utils/square-order-mapper';
import {
    adHocMappingsOf,
    lineKey,
    mappedMenuItemIds,
    ORDER_LINE_RELATIONS,
    SquareOrderIngestService,
    squareLineCreateDto,
} from './square-order-ingest.service';

type ConvertOrderOutcome =
    | { kind: 'converted'; lineIds: number[] }
    | { kind: 'failed' };

export interface SquareConversionResult {
    /** Pending lines now placed on their orders (status `resolved`). */
    convertedLineIds: number[];
    /**
     * Orders `OrderService` rejected: their lines stay pending and the
     * order gets a `validation_failed` issue.
     */
    failedOrderIds: number[];
}

/**
 * Converts pending unresolved lines into order items once they resolve: after
 * a mapping change (variation, modifier, item hint, size alias), an ad-hoc
 * mapping, a retry, or unfreezing the order.
 *
 * Each line is rebuilt from its row (variation id, modifier snapshot,
 * quantity) and placed with the current links, exactly as ingest would place
 * it; no Square call is made. Only orders that are `ACTIVE`, not frozen and
 * still `linked` are converted, regardless of due date; other lines wait.
 * One `OrderService.update` per order, with the resolving user as revision
 * actor, and the order link's line map and the lines' `resolved` status are
 * written in that same transaction (through `OrderWriteHooks`). An order that
 * fails validation keeps its lines pending, gets an issue, and doesn't stop
 * the others.
 */
@Injectable()
export class SquareLineConversionService implements OnModuleInit {
    constructor(
        @InjectRepository(SquareUnresolvedLine)
        private readonly unresolvedRepo: Repository<SquareUnresolvedLine>,
        @InjectRepository(SquareOrderLink)
        private readonly orderLinkRepo: Repository<SquareOrderLink>,
        @InjectRepository(SquareOrderIssue)
        private readonly issueRepo: Repository<SquareOrderIssue>,
        @InjectRepository(SquareVariationLink)
        private readonly variationLinkRepo: Repository<SquareVariationLink>,
        @InjectRepository(SquareModifierLink)
        private readonly modifierLinkRepo: Repository<SquareModifierLink>,
        @InjectRepository(Order)
        private readonly orderRepo: Repository<Order>,
        private readonly ingest: SquareOrderIngestService,
        private readonly orderService: OrderService,
        private readonly orderWriteHooks: OrderWriteHooks,
        private readonly requestContext: RequestContextService,
    ) {}

    onModuleInit(): void {
        // Lines on a frozen order wait until it's unfrozen.
        // Orders carry no connection; the order's pending lines do.
        this.orderWriteHooks.onUnfrozen(async (order) => {
            const line = await this.unresolvedRepo.findOne({
                where: { orderId: order.id, status: 'pending' },
                select: { id: true, connectionId: true },
            });
            if (line) {
                await this.convertForOrders(line.connectionId, [order.id]);
            }
        });
    }

    /** Pending lines of these variation links. */
    async convertForVariationLinks(
        connectionId: number,
        variationLinkIds: number[],
    ): Promise<SquareConversionResult> {
        const links = variationLinkIds.length
            ? await this.variationLinkRepo.find({
                  where: { connectionId, id: In(variationLinkIds) },
                  select: { id: true, squareVariationId: true },
              })
            : [];
        if (!links.length) {
            return emptyResult();
        }
        return this.convertRows(
            connectionId,
            await this.unresolvedRepo.find({
                where: {
                    connectionId,
                    status: 'pending',
                    squareVariationId: In(
                        links.map((l) => l.squareVariationId),
                    ),
                },
            }),
        );
    }

    /** Pending lines with one of these modifier links among their modifiers. */
    async convertForModifierLinks(
        connectionId: number,
        modifierLinkIds: number[],
    ): Promise<SquareConversionResult> {
        const links = modifierLinkIds.length
            ? await this.modifierLinkRepo.find({
                  where: { connectionId, id: In(modifierLinkIds) },
                  select: { id: true, squareModifierId: true },
              })
            : [];
        if (!links.length) {
            return emptyResult();
        }
        const rows = await this.unresolvedRepo
            .createQueryBuilder('line')
            .where('line.connectionId = :connectionId', { connectionId })
            .andWhere("line.status = 'pending'")
            .andWhere(
                `EXISTS (SELECT 1 FROM jsonb_array_elements("line"."squareModifiers") m
                    WHERE m->>'squareModifierId' = ANY(:modifierIds))`,
                { modifierIds: links.map((l) => l.squareModifierId) },
            )
            .getMany();
        return this.convertRows(connectionId, rows);
    }

    /** Every pending line of these orders. */
    async convertForOrders(
        connectionId: number,
        orderIds: number[],
    ): Promise<SquareConversionResult> {
        if (!orderIds.length) {
            return emptyResult();
        }
        return this.convertRows(
            connectionId,
            await this.unresolvedRepo.find({
                where: {
                    connectionId,
                    status: 'pending',
                    orderId: In(orderIds),
                },
            }),
        );
    }

    /** These lines, if still pending. */
    async convertLines(
        connectionId: number,
        lineIds: number[],
    ): Promise<SquareConversionResult> {
        if (!lineIds.length) {
            return emptyResult();
        }
        return this.convertRows(
            connectionId,
            await this.unresolvedRepo.find({
                where: { connectionId, status: 'pending', id: In(lineIds) },
            }),
        );
    }

    /** A disabled variation's pending lines are dismissed (connection-wide). */
    async dismissPendingForVariation(
        connectionId: number,
        squareVariationId: string,
    ): Promise<void> {
        await this.unresolvedRepo.update(
            { connectionId, squareVariationId, status: 'pending' },
            { status: 'dismissed' },
        );
    }

    private async convertRows(
        connectionId: number,
        rows: SquareUnresolvedLine[],
    ): Promise<SquareConversionResult> {
        const byOrder = new Map<number, SquareUnresolvedLine[]>();
        for (const row of rows) {
            if (row.orderId != null) {
                byOrder.set(row.orderId, [
                    ...(byOrder.get(row.orderId) ?? []),
                    row,
                ]);
            }
        }
        const actorUserId = this.requestContext.get<number>('userId');
        const result = emptyResult();
        for (const orderId of [...byOrder.keys()].sort((a, b) => a - b)) {
            const outcome = await this.convertOrderWithRetry(
                connectionId,
                orderId,
                byOrder.get(orderId)!,
                actorUserId,
            );
            if (outcome.kind === 'conflict') {
                // Lines stay pending for the next conversion trigger
                continue;
            }
            if (outcome.kind === 'failed') {
                result.failedOrderIds.push(orderId);
            } else {
                result.convertedLineIds.push(...outcome.lineIds);
            }
        }
        return result;
    }

    /**
     * The order update sends the version loaded with the order. On
     * `VERSION_CONFLICT` (someone wrote the order in between) the order and
     * its still-pending lines are reloaded and converted once more; a second
     * conflict leaves the lines pending, with no issue.
     */
    private async convertOrderWithRetry(
        connectionId: number,
        orderId: number,
        rows: SquareUnresolvedLine[],
        actorUserId: number | undefined,
    ): Promise<ConvertOrderOutcome | { kind: 'conflict' }> {
        try {
            return await this.convertOrder(
                connectionId,
                orderId,
                rows,
                actorUserId,
            );
        } catch (err) {
            if (!(err instanceof VersionConflictException)) {
                throw err;
            }
        }
        const stillPending = await this.unresolvedRepo.find({
            where: {
                connectionId,
                orderId,
                status: 'pending',
                id: In(rows.map((row) => row.id)),
            },
        });
        try {
            return await this.convertOrder(
                connectionId,
                orderId,
                stillPending,
                actorUserId,
            );
        } catch (err) {
            if (!(err instanceof VersionConflictException)) {
                throw err;
            }
            return { kind: 'conflict' };
        }
    }

    private async convertOrder(
        connectionId: number,
        orderId: number,
        rows: SquareUnresolvedLine[],
        actorUserId: number | undefined,
    ): Promise<ConvertOrderOutcome> {
        if (!rows.length) {
            return { kind: 'converted', lineIds: [] };
        }
        const order = await this.orderRepo.findOne({
            where: { id: orderId },
            relations: ORDER_LINE_RELATIONS,
        });
        const link = await this.orderLinkRepo.findOne({
            where: { connectionId, orderId, status: 'linked' },
            relations: { locationLink: true },
        });
        if (
            !order ||
            !link ||
            order.status !== ORDER_STATUSES.ACTIVE ||
            order.isFrozen
        ) {
            return { kind: 'converted', lineIds: [] };
        }

        const input = await this.mappingInput(connectionId, rows);
        const placed: {
            row: SquareUnresolvedLine;
            lines: PlannedSquareLine[];
        }[] = [];
        const dismissedIds: number[] = [];
        const newReasons = new Map<SquareUnresolvedLineReason, number[]>();
        for (const row of rows) {
            const placement = placeSquareLine(
                toLineItem(row),
                row.squareLineUid,
                row.quantity,
                input,
            );
            if (placement.kind === 'placed') {
                placed.push({ row, lines: placement.items });
            } else if (placement.kind === 'skip') {
                // The variation was disabled since the line was recorded
                dismissedIds.push(row.id);
            } else if (
                placement.kind === 'unresolved' &&
                placement.reason !== row.reason
            ) {
                newReasons.set(placement.reason, [
                    ...(newReasons.get(placement.reason) ?? []),
                    row.id,
                ]);
            }
        }
        if (dismissedIds.length) {
            await this.unresolvedRepo.update(
                { id: In(dismissedIds), status: 'pending' },
                { status: 'dismissed' },
            );
        }
        for (const [reason, ids] of newReasons) {
            await this.unresolvedRepo.update(
                { id: In(ids), status: 'pending' },
                { reason },
            );
        }
        if (!placed.length) {
            return { kind: 'converted', lineIds: [] };
        }

        const existingItems = order.orderedItems ?? [];
        const dto = orderToDto(order, {
            orderedItems: [
                // the full set: current items echoed unchanged
                ...existingItems.map((item) => orderMenuItemToRowDto(item)),
                ...placed.flatMap((p) => p.lines.map(squareLineCreateDto)),
            ],
        });
        const lineIds = placed.map((p) => p.row.id);
        try {
            await runAsSquareSystemWriter(
                this.requestContext,
                { actorUserId },
                () =>
                    this.orderWriteHooks.runWithInTransactionHook(
                        order.id,
                        (manager) =>
                            this.afterConvert(manager, {
                                link,
                                existingItemIds: new Set(
                                    existingItems.map((item) => item.id),
                                ),
                                lines: placed.flatMap((p) => p.lines),
                                lineIds,
                            }),
                        () => this.orderService.update(order.id, dto),
                    ),
            );
        } catch (err) {
            if (!(err instanceof ValidationException)) {
                throw err;
            }
            await this.recordFailure(order, link, lineIds, err);
            return { kind: 'failed' };
        }
        return { kind: 'converted', lineIds };
    }

    /**
     * In the order update's transaction: the new items join the line map,
     * the lines become resolved, and an open conversion issue is resolved.
     */
    private async afterConvert(
        manager: EntityManager,
        args: {
            link: SquareOrderLink;
            existingItemIds: Set<number>;
            lines: PlannedSquareLine[];
            lineIds: number[];
        },
    ): Promise<void> {
        const { link } = args;
        const items = await manager.find(OrderMenuItem, {
            where: { parentOrder: { id: link.orderId! } },
            relations: ['menuItem', 'size'],
        });
        const newIdByKey = new Map(
            items
                .filter((item) => !args.existingItemIds.has(item.id))
                .map((item) => [
                    lineKey(item.menuItem.id, item.size?.id),
                    item.id,
                ]),
        );
        const lineMap = { ...link.lineMap };
        for (const line of args.lines) {
            const id = newIdByKey.get(
                lineKey(line.menuItemId, line.menuItemSizeId),
            );
            if (id !== undefined) {
                lineMap[line.squareLineUid] = [
                    ...(lineMap[line.squareLineUid] ?? []),
                    id,
                ];
            }
        }
        await manager.update(SquareOrderLink, { id: link.id }, { lineMap });
        await manager.update(
            SquareUnresolvedLine,
            { id: In(args.lineIds), status: 'pending' },
            { status: 'resolved' },
        );
        const issue = await manager.findOne(SquareOrderIssue, {
            where: {
                connectionId: link.connectionId,
                squareOrderId: link.squareOrderId,
            },
        });
        if (issue?.status === 'open' && issue.detail?.unresolvedLineIds) {
            await manager.update(
                SquareOrderIssue,
                { id: issue.id },
                { status: 'resolved', lastAttemptAt: new Date() },
            );
        }
    }

    /**
     * Records the rejected conversion as the order's issue. An open issue
     * from a rejected Square update is left alone (it's the one staff need
     * to see first), and a dismissed issue stays dismissed.
     */
    private async recordFailure(
        order: Order,
        link: SquareOrderLink,
        lineIds: number[],
        err: ValidationException,
    ): Promise<void> {
        const existing = await this.issueRepo.findOne({
            where: {
                connectionId: link.connectionId,
                squareOrderId: link.squareOrderId,
            },
        });
        if (
            existing?.status === 'open' &&
            !existing.detail?.unresolvedLineIds
        ) {
            return;
        }
        const issue =
            existing ??
            this.issueRepo.create({
                connectionId: link.connectionId,
                squareOrderId: link.squareOrderId,
            });
        Object.assign(issue, {
            squareLocationId: link.locationLink!.squareLocationId,
            squareVersion: link.squareVersion,
            locationId: link.locationLink!.locationId,
            orderId: order.id,
            reason: 'validation_failed',
            detail: {
                validationErrors: err.errors,
                unresolvedLineIds: lineIds,
            },
            status: issue.status === 'dismissed' ? 'dismissed' : 'open',
            lastAttemptAt: new Date(),
        });
        await this.issueRepo.save(issue);
    }

    /** The current links (and container definitions) these lines need. */
    private async mappingInput(
        connectionId: number,
        rows: SquareUnresolvedLine[],
    ): Promise<SquareLineMappingInput> {
        const variationIds = [
            ...new Set(
                rows
                    .map((row) => row.squareVariationId)
                    .filter((id): id is string => id != null),
            ),
        ];
        const modifierIds = [
            ...new Set(
                rows
                    .flatMap((row) => row.squareModifiers)
                    .map((m) => m.squareModifierId)
                    .filter((id): id is string => id != null),
            ),
        ];
        const variations = new Map(
            (variationIds.length
                ? await this.variationLinkRepo.find({
                      where: {
                          connectionId,
                          squareVariationId: In(variationIds),
                      },
                  })
                : []
            ).map((link) => [link.squareVariationId, link]),
        );
        const modifiers = new Map(
            (modifierIds.length
                ? await this.modifierLinkRepo.find({
                      where: {
                          connectionId,
                          squareModifierId: In(modifierIds),
                      },
                  })
                : []
            ).map((link) => [link.squareModifierId, link]),
        );
        const adHocMappings = adHocMappingsOf(rows);
        return {
            variations,
            modifiers,
            adHocMappings,
            containers: await this.ingest.loadContainers(connectionId, [
                ...mappedMenuItemIds(variations.values()),
                ...mappedMenuItemIds(adHocMappings.values()),
            ]),
        };
    }
}

function emptyResult(): SquareConversionResult {
    return { convertedLineIds: [], failedOrderIds: [] };
}

/** The Square line an unresolved row was recorded from (no money). */
function toLineItem(row: SquareUnresolvedLine): Square.OrderLineItem {
    return {
        uid: row.squareLineUid,
        quantity: String(row.quantity),
        catalogObjectId: row.squareVariationId ?? undefined,
        name: row.squareItemName ?? undefined,
        variationName: row.squareVariationName ?? undefined,
        modifiers: row.squareModifiers.map((m) => ({
            catalogObjectId: m.squareModifierId ?? undefined,
            name: m.name ?? undefined,
            quantity: String(m.quantity),
        })),
    };
}
