import {
    BadRequestException,
    forwardRef,
    Inject,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { LocationScopedServiceBase } from '../../../common/base/location-scoped-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { REVISION_ENTITY_TYPES } from '../../revision-history/constants/revision-entity-type';
import { RevisionHistoryService } from '../../revision-history/revision-history.service';
import {
    buildCreatedChangeLog,
    buildRevertedChangeLog,
    buildSnapshotUpdatedChangeLog,
    PersistedChangeLog,
} from '../../revision-history/utils/change-log-builder';
import { getRevisionActor } from '../../revision-history/utils/revision-actor.util';
import { diffSnapshots } from '../../revision-history/utils/snapshot-diff';
import { OrderContainerItem } from '../entities/order-container-item.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { OrderCategory } from '../entities/order-category.entity';
import { Order, OrderEntity } from '../entities/order.entity';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { RecurringOrderSchedule } from '../entities/recurring-order-schedule.entity';
import { syncOrderMenuItems } from '../utils/order-item-rows';
import { syncRecurrenceSchedule } from '../utils/recurrence-schedule';
import {
    isOrderSnapshotV1,
    OrderSnapshotV1,
} from '../utils/snapshots/order-snapshot.v1';
import {
    isOrderSnapshotV2,
    ORDER_SNAPSHOT_V2_PAYLOAD_VERSION,
    orderToSnapshotV2,
    OrderSnapshotV2,
} from '../utils/snapshots/order-snapshot.v2';
import { OrderDto } from '../dto/order/order.dto';
import { ORDER_DTO_RELATIONS } from '../utils/entity-transformers/order.dto.transformer';
import {
    OCCURRENCE_STATES,
    OCCURRENCE_TYPES,
    OccurrenceState,
    OccurrenceType,
} from '../utils/occurence-types';
import { ORDER_STATUSES, OrderStatus } from '../utils/order-statuses';
import { OrderValidator } from '../validators/order.validator';
import { OrderRecurrenceService } from './order-recurrence.service';
import { OrderSquareStatusService } from './order-square-status.service';
import { OrderWriteHooks } from './order-write-hooks.service';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';

@Injectable()
export class OrderService extends LocationScopedServiceBase<OrderEntity> {
    /** Updates whose snapshot diff wasn't empty, from the in-transaction hook to the committed one. */
    private readonly changedUpdates = new WeakSet<Order>();

    constructor(
        @InjectRepository(Order)
        repo: Repository<Order>,
        requestContextService: RequestContextService,
        validator: OrderValidator,

        // forwardRef: OrderRecurrenceService resolves this service lazily
        // (ModuleRef), so the two files import each other
        @Inject(forwardRef(() => OrderRecurrenceService))
        private readonly orderRecurrenceService: OrderRecurrenceService,
        private readonly revisionHistoryService: RevisionHistoryService,
        private readonly orderWriteHooks: OrderWriteHooks,
        private readonly squareStatus: OrderSquareStatusService,
    ) {
        super(repo, 'OrderService', requestContextService, validator);
    }

    protected async createEntity(
        dto: OrderDto,
        manager: EntityManager,
    ): Promise<Order> {
        // Recurrence is server-managed: a schedule makes a template anchored
        // at the schedule's start date. Only the cloner makes occurrences.
        const schedule = dto.recurrenceSchedule;

        const result = manager.create(Order, {
            category:
                dto.categoryId === null
                    ? null
                    : manager.create(OrderCategory, { id: dto.categoryId }),
            recipient: dto.recipient,
            fulfillmentDate: dto.fulfillmentDate,
            fulfillmentType: dto.fulfillmentType,
            fulfillmentContactName: dto.fulfillmentContactName,
            deliveryAddress: dto.deliveryAddress,
            phoneNumber: dto.phoneNumber,
            email: dto.email,
            note: dto.note,
            isFrozen: dto.isFrozen,
            status: dto.status as OrderStatus,
            occurrenceType: schedule ? OCCURRENCE_TYPES.TEMPLATE : null,
            occurrenceState: null,
            recurrenceDate: schedule ? schedule.startDate : null,
            templateOrderId: null,
            locationId: dto.locationId,
        });

        const savedResult = await manager.save(result);

        // Saved first: items need the order's id.
        if (dto.orderedItems.length) {
            await syncOrderMenuItems(
                manager,
                savedResult,
                [],
                dto.orderedItems,
            );
            await manager.save(savedResult);
        }

        // Saved first too: the schedule needs the order's id. null on
        // create means no schedule, which is already the case.
        if (dto.recurrenceSchedule) {
            await syncRecurrenceSchedule(
                manager,
                savedResult,
                dto.recurrenceSchedule,
            );
            await manager.save(savedResult);
        }

        return savedResult;
    }

    /**
     * Applies the full DTO. `locationId` is immutable (the validator rejects
     * a change) and isn't copied. The recurrence fields are derived from the
     * schedule; `occurrenceState` and `templateOrderId` are only set by the
     * cloner and the generated-to-modified promotion.
     */
    protected async updateEntity(
        dto: OrderDto,
        manager: EntityManager,
        entity: Order,
    ): Promise<void> {
        entity.recipient = dto.recipient;
        entity.fulfillmentDate = dto.fulfillmentDate;
        entity.fulfillmentType = dto.fulfillmentType;
        entity.fulfillmentContactName = dto.fulfillmentContactName;
        entity.deliveryAddress = dto.deliveryAddress;
        entity.phoneNumber = dto.phoneNumber;
        entity.email = dto.email;
        entity.note = dto.note;
        entity.isFrozen = dto.isFrozen;
        entity.status = dto.status as OrderStatus;
        entity.category =
            dto.categoryId === null
                ? null
                : manager.create(OrderCategory, { id: dto.categoryId });

        await syncOrderMenuItems(
            manager,
            entity,
            entity.orderedItems ?? [],
            dto.orderedItems,
        );

        // A single nullable child: an object creates or updates the schedule
        // in place, null removes it. A schedule makes the order a template
        // anchored at its start date (the validator rejects one on an
        // occurrence). Removing a template's schedule makes it a plain order;
        // an occurrence (no schedule) echoes null and keeps its fields.
        if (dto.recurrenceSchedule) {
            entity.occurrenceType = OCCURRENCE_TYPES.TEMPLATE;
            entity.recurrenceDate = dto.recurrenceSchedule.startDate;
        } else if (entity.occurrenceType === OCCURRENCE_TYPES.TEMPLATE) {
            entity.occurrenceType = null;
            entity.recurrenceDate = null;
        }
        await syncRecurrenceSchedule(manager, entity, dto.recurrenceSchedule);

        await manager.save(entity);
    }

    /**
     * Same side effects as after a successful update (e.g. regenerate recurring occurrences).
     */
    async runAfterOrderPersist(orderId: number): Promise<void> {
        const entity = await this.entityRepo.findOne({
            where: { id: orderId },
        });
        if (entity?.occurrenceType === OCCURRENCE_TYPES.TEMPLATE) {
            await this.orderRecurrenceService.handleTemplateOrderUpdate(
                orderId,
            );
        }
    }

    protected async afterCreateInTransaction(
        manager: EntityManager,
        entity: Order,
    ): Promise<void> {
        const full = await this.loadSnapshotTree(manager, entity.id);
        if (!full) {
            return;
        }
        await this.appendRevision(
            manager,
            full,
            buildCreatedChangeLog(getRevisionActor(this.requestContextService)),
        );

        if (full.occurrenceType === OCCURRENCE_TYPES.TEMPLATE) {
            await this.orderRecurrenceService.materializeTemplateOnCreate(
                full.id,
                manager,
            );
        }
    }

    /** The before-snapshot, from the tree `update` loaded (`getUpdateDiffRelations`). */
    protected captureBeforeUpdate(entity: Order): OrderSnapshotV2 {
        return orderToSnapshotV2(entity);
    }

    /**
     * Diffs the before-snapshot against an in-transaction reload. An empty
     * diff (a request echoing the stored order, a repeated Square webhook)
     * writes no revision and changes nothing else. A non-empty one:
     * - promotes a generated occurrence to modified, so regeneration keeps
     *   the edit (`removeFutureGeneratedOrders` only deletes generated ones);
     * - appends a revision whose change log is the diff;
     * - marks the update as changed for `afterUpdateCommitted`.
     */
    protected async afterUpdateInTransaction(
        manager: EntityManager,
        entity: Order,
        ctx: { before?: unknown },
    ): Promise<void> {
        await this.orderWriteHooks.runInTransaction(manager, entity);
        const before = ctx.before as OrderSnapshotV2 | undefined;
        const full = await this.loadSnapshotTree(manager, entity.id);
        if (!before || !full) {
            return;
        }
        if (!diffSnapshots(before, orderToSnapshotV2(full)).length) {
            return;
        }

        if (
            full.occurrenceType === OCCURRENCE_TYPES.OCCURRENCE &&
            full.occurrenceState === OCCURRENCE_STATES.GENERATED
        ) {
            await manager.update(Order, full.id, {
                occurrenceState: OCCURRENCE_STATES.MODIFIED,
            });
            full.occurrenceState = OCCURRENCE_STATES.MODIFIED;
            entity.occurrenceState = OCCURRENCE_STATES.MODIFIED;
        }

        await this.appendRevision(
            manager,
            full,
            buildSnapshotUpdatedChangeLog(
                diffSnapshots(before, orderToSnapshotV2(full)),
                ORDER_SNAPSHOT_V2_PAYLOAD_VERSION,
                getRevisionActor(this.requestContextService),
            ),
        );
        this.changedUpdates.add(entity);
    }

    /**
     * After a changed update commits: an order that was frozen before and
     * isn't after is announced as unfrozen (other modules act on it, e.g.
     * Square line conversion), and a template's occurrences are regenerated.
     */
    protected async afterUpdateCommitted(
        entity: Order,
        ctx: { before?: unknown },
    ): Promise<void> {
        if (!this.changedUpdates.delete(entity)) {
            return;
        }
        const before = ctx.before as OrderSnapshotV2 | undefined;
        if (before?.isFrozen && !entity.isFrozen) {
            await this.orderWriteHooks.emitUnfrozen(entity);
        }
        await this.runAfterOrderPersist(entity.id);
    }

    private async loadSnapshotTree(
        manager: EntityManager,
        id: number,
    ): Promise<Order | null> {
        return manager.findOne(Order, {
            where: { id },
            relations: this.getUpdateDiffRelations(),
        });
    }

    private async appendRevision(
        manager: EntityManager,
        full: Order,
        changeLog: PersistedChangeLog,
    ): Promise<void> {
        await this.revisionHistoryService.appendRevision(manager, {
            entityType: REVISION_ENTITY_TYPES.ORDER,
            entityId: full.id,
            changeLog,
            payload: orderToSnapshotV2(full) as unknown as Record<
                string,
                unknown
            >,
        });
    }

    /**
     * Restores an order from a stored snapshot (revert). Caller commits transaction.
     */
    async applyOrderSnapshotV1(
        manager: EntityManager,
        order: Order,
        snap: OrderSnapshotV1,
    ): Promise<void> {
        order.recipient = snap.recipient;
        order.fulfillmentDate = new Date(snap.fulfillmentDate);
        order.fulfillmentType = snap.fulfillmentType;
        order.fulfillmentContactName = snap.fulfillmentContactName;
        order.deliveryAddress = snap.deliveryAddress;
        order.phoneNumber = snap.phoneNumber;
        order.email = snap.email;
        order.note = snap.note;
        order.isFrozen = snap.isFrozen;
        order.status =
            (snap.status as OrderStatus | undefined) ?? ORDER_STATUSES.ACTIVE;

        if (snap.categoryId != null) {
            const exists = await manager.findOne(OrderCategory, {
                where: { id: snap.categoryId },
            });
            order.category = exists
                ? manager.create(OrderCategory, { id: snap.categoryId })
                : null;
        } else {
            order.category = null;
        }

        order.occurrenceType = snap.occurrenceType as OccurrenceType | null;
        order.occurrenceState = snap.occurrenceState as OccurrenceState | null;
        order.recurrenceDate = snap.recurrenceDate
            ? new Date(snap.recurrenceDate)
            : null;
        order.templateOrderId = snap.templateOrderId;

        const existingLines = await manager.find(OrderMenuItem, {
            where: { parentOrder: { id: order.id } },
            relations: ['containerOrderMenuItems'],
        });
        for (const line of existingLines) {
            await manager.remove(line);
        }
        order.orderedItems = [];

        for (const line of snap.orderedItems) {
            const omi = manager.create(OrderMenuItem, {
                parentOrder: order,
                menuItem: manager.create(MenuItem, { id: line.menuItemId }),
                size:
                    line.sizeId != null
                        ? manager.create(MenuItemSize, { id: line.sizeId })
                        : null,
                quantity: line.quantity,
                locationId: order.locationId,
            });
            const savedLine = await manager.save(omi);
            for (const c of line.containerItems) {
                const oci = manager.create(OrderContainerItem, {
                    parentOrderMenuItem: savedLine,
                    containedMenuItem: manager.create(MenuItem, {
                        id: c.containedMenuItemId,
                    }),
                    containedItemSize: manager.create(MenuItemSize, {
                        id: c.containedItemSizeId,
                    }),
                    quantity: c.quantity,
                    locationId: order.locationId,
                });
                await manager.save(oci);
            }
        }

        if (snap.recurrenceSchedule === null) {
            const existingSchedule = order.recurrenceSchedule;
            order.recurrenceSchedule = null;
            if (existingSchedule) {
                await manager.remove(existingSchedule);
            }
        } else {
            const existingSchedule = order.recurrenceSchedule;
            if (existingSchedule) {
                await manager.remove(existingSchedule);
                order.recurrenceSchedule = null;
            }
            const rs = manager.create(RecurringOrderSchedule, {
                order,
                rrule: snap.recurrenceSchedule.rrule,
                startDate: new Date(snap.recurrenceSchedule.startDate),
                endDate: snap.recurrenceSchedule.endDate
                    ? new Date(snap.recurrenceSchedule.endDate)
                    : null,
                timezone:
                    snap.recurrenceSchedule.timezone ?? 'America/New_York',
                locationId: order.locationId,
            });
            order.recurrenceSchedule = await manager.save(rs);
        }

        await manager.save(order);
    }

    async revertToRevision(
        orderId: number,
        targetRevisionNumber: number,
    ): Promise<Order> {
        // Authorize the order itself before touching revision history — the
        // raw `manager.findOne` calls below intentionally bypass
        // LocationScopedServiceBase's scoping (they need full relation graphs
        // mid-transaction), so this is the one place in this method
        // location authorization is enforced. RevisionHistoryService
        // has no location awareness of its own.
        await this.findOne(orderId);
        // A revert replaces every line (new ids), which would orphan the
        // Square line map: a linked order must be detached first.
        await this.squareStatus.assertNotSquareOwned(orderId);

        const row = await this.revisionHistoryService.getRevisionRow(
            REVISION_ENTITY_TYPES.ORDER,
            orderId,
            targetRevisionNumber,
        );
        if (!row) {
            throw new NotFoundException(
                `Revision ${targetRevisionNumber} not found for order ${orderId}`,
            );
        }
        const payload = row.payload;
        if (!isOrderSnapshotV1(payload) && !isOrderSnapshotV2(payload)) {
            throw new BadRequestException(
                'Unsupported or invalid order snapshot payload',
            );
        }

        // A revert carries no body, so it bumps the version without a
        // compare: a PUT with the pre-revert version then conflicts.
        await this.bumpVersion([orderId], async (manager) => {
            const order = await manager.findOne(Order, {
                where: { id: orderId },
                relations: [
                    'category',
                    'orderedItems',
                    'orderedItems.menuItem',
                    'orderedItems.size',
                    'orderedItems.containerOrderMenuItems',
                    'recurrenceSchedule',
                ],
            });
            if (!order) {
                throw new NotFoundException();
            }
            // V2 is V1 plus row ids, which revert doesn't use
            await this.applyOrderSnapshotV1(
                manager,
                order,
                payload as unknown as OrderSnapshotV1,
            );
            const full = await this.loadSnapshotTree(manager, orderId);
            if (!full) {
                throw new NotFoundException();
            }
            await this.appendRevision(
                manager,
                full,
                buildRevertedChangeLog(
                    targetRevisionNumber,
                    getRevisionActor(this.requestContextService),
                ),
            );
        });

        // regeneration writes the template's occurrences: drop list keys again
        try {
            await this.runAfterOrderPersist(orderId);
        } finally {
            await this.invalidateCache([orderId]);
        }

        const result = await this.entityRepo.findOne({
            where: { id: orderId },
            relations: this.getUpdateDiffRelations(),
        });
        if (!result) {
            throw new NotFoundException();
        }
        return result;
    }

    protected getUpdateDiffRelations(): string[] {
        return [...ORDER_DTO_RELATIONS];
    }

    /**
     * Cancelled orders are left out of the default list: unless the caller
     * filters on `status` explicitly, only `ACTIVE` orders are returned.
     */
    async findAll(
        options?: Parameters<
            LocationScopedServiceBase<OrderEntity>['findAll']
        >[0],
    ): Promise<PaginatedResult<Order>> {
        const filters = options?.filters ?? [];
        const hasStatusFilter = filters.some((f) => f.startsWith('status='));
        return super.findAll({
            ...options,
            filters: hasStatusFilter
                ? filters
                : [...filters, `status=${ORDER_STATUSES.ACTIVE}`],
        });
    }

    protected applySearch(
        query: SelectQueryBuilder<Order>,
        search: string,
    ): void {
        query
            .leftJoin('entity.orderedItems', 'searchOrderedItem')
            .leftJoin('searchOrderedItem.menuItem', 'searchMenuItem')
            .andWhere(
                `(LOWER(entity.recipient) LIKE :search OR LOWER(searchMenuItem.name) LIKE :search)`,
                { search: `%${search.toLowerCase()}%` },
            );
    }

    protected applyFilters(
        query: SelectQueryBuilder<Order>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.category && filters.category.length > 0) {
            query.andWhere('entity.category IN (:...categories)', {
                categories: filters.category,
            });
        }

        if (filters.isFrozen && filters.isFrozen.length > 0) {
            query.andWhere('entity.isFrozen IN (:...isFrozen)', {
                isFrozen: filters.isFrozen,
            });
        }

        if (filters.status && filters.status.length > 0) {
            query.andWhere('entity.status IN (:...status)', {
                status: filters.status,
            });
        }

        if (filters.fulfillmentType && filters.fulfillmentType.length > 0) {
            query.andWhere('entity.fulfillmentType IN (:...fulfillmentType)', {
                fulfillmentType: filters.fulfillmentType,
            });
        }
    }

    protected applyDate(
        query: SelectQueryBuilder<Order>,
        startDate: string,
        endDate?: string,
        dateBy?: string,
    ): void {
        if (dateBy === 'createdAt' || dateBy === 'fulfillmentDate') {
            query.andWhere(`DATE(entity.${dateBy}) >= :startDate`, {
                startDate,
            });

            if (endDate) {
                query.andWhere(`DATE(entity.${dateBy}) <= :endDate`, {
                    endDate,
                });
            }
        }
    }

    protected applySortBy(
        query: SelectQueryBuilder<Order>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'category') {
            query.leftJoinAndSelect('entity.category', 'category');
            query.orderBy(`category.name`, sortOrder);
        } else if (sortBy === 'recipient') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        } else if (sortBy === 'fulfillmentDate') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        } else if (sortBy === 'createdAt') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
