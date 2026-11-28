import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Location } from '../../locations/entities/location.entity';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateOrderDto } from '../dto/order/create-order.dto';
import { UpdateOrderDto } from '../dto/order/update-order.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order, OrderEntity } from '../entities/order.entity';
import { RecurringOrderSchedule } from '../entities/recurring-order-schedule.entity';
import { OrderSquareStatusService } from '../services/order-square-status.service';
import { OCCURRENCE_TYPES } from '../utils/occurence-types';
import {
    CurrentOrderMenuItem,
    orderMenuItemKey,
    validateOrderMenuItemRow,
} from '../utils/order-item-rows';
import {
    squareOwnershipViolations,
    SquareOwnershipViolations,
} from '../utils/square-ownership';
import { OrderValidatorIdentity } from './identities/order.validator.identity.interface';
import { RecurringOrderScheduleValidatorIdentity } from './identities/recurring-order-schedule.identity.interface';
import { RecurringOrderScheduleValidator } from './recurring-order-schedule.validator';

@Injectable()
export class OrderValidator extends ValidatorBase<
    OrderEntity,
    OrderValidatorIdentity
> {
    constructor(
        @InjectRepository(Order)
        private readonly repo: Repository<Order>,

        @InjectRepository(OrderCategory)
        private readonly orderCategoryRepo: Repository<OrderCategory>,

        private readonly recurringOrderScheduleValidator: RecurringOrderScheduleValidator,

        @InjectRepository(OrderMenuItem)
        private readonly orderItemRepo: Repository<OrderMenuItem>,

        @InjectRepository(RecurringOrderSchedule)
        private readonly scheduleRepo: Repository<RecurringOrderSchedule>,
        requestContextService: RequestContextService,

        private readonly squareStatus: OrderSquareStatusService,

        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,

        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,

        @InjectRepository(MenuItemSize)
        private readonly menuItemSizeRepo: Repository<MenuItemSize>,

        @InjectRepository(MenuItemContainerItem)
        private readonly menuItemContainerItemRepo: Repository<MenuItemContainerItem>,
    ) {
        super(repo, 'Order', requestContextService);
    }

    protected async validateIdentity(
        identity: OrderValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        this.helper.enforceUnchanged(
            identity.existingLocationId,
            identity.locationId,
            'locationId',
            errorMap,
        );

        this.enforceSquareOwnership(
            identity.squareOwnershipViolations,
            errorMap,
        );

        // The category must be in the business of the order's location.
        // null clears the category (or creates without one): nothing to look
        // up. With no known business (location missing), only existence is
        // checked.
        if (identity.businessId != null) {
            await this.helper.enforceSameBusiness(
                identity.businessId,
                [
                    {
                        field: 'category',
                        repo: this.orderCategoryRepo,
                        id: identity.categoryId,
                    },
                ],
                errorMap,
            );
        } else if (identity.categoryId != null) {
            await this.helper.enforceExists(
                identity.categoryId,
                this.orderCategoryRepo,
                'category',
                errorMap,
            );
        }

        //if (identity.deliveryAddress) { }

        //if (identity.email) { }

        //if (identity.fulfillmentContactName) { }

        //if (identity.fulfillmentDate) { }

        if (identity.fulfillmentType) {
            this.helper.enforceConditionalRequired(
                identity,
                'fulfillmentType',
                'delivery',
                ['deliveryAddress', 'phoneNumber'],
                errorMap,
            );
        }

        //if (identity.isFrozen) { }

        //if (identity.note) { }

        //if (identity.phoneNumber) { }

        //if (identity.recipient) { }

        if (identity.orderedItems !== undefined) {
            await this.validateOrderedItems(identity, errorMap);
        }

        /*if (identity.reccurenceDate !== undefined) {
        }*/

        if (
            identity.templateOrderId !== null &&
            identity.templateOrderId !== undefined
        ) {
            await this.helper.enforceExists(
                identity.templateOrderId,
                this.repo,
                'templateOrderId',
                errorMap,
            );
            // occurence type must be set to OCCURENCE
            if (identity.occurrenceType !== OCCURRENCE_TYPES.OCCURRENCE) {
                errorMap.addError('INCONSISTENT_STATE', undefined, [
                    'occurrenceState',
                ]);
            }
            // must have a occurence state
            if (identity.occurrenceState === undefined) {
                errorMap.addError('INCONSISTENT_STATE', undefined, [
                    'occurrenceState',
                ]);
            }
        }

        if (identity.recurrenceSchedule) {
            await this.helper.enforceNestedOwnership(
                [identity.recurrenceSchedule],
                id,
                this.scheduleRepo,
                'order',
                'recurrenceSchedule',
                errorMap,
            );

            await this.recurringOrderScheduleValidator.validateNestedIdentity(
                'recurrenceSchedule',
                identity.recurrenceSchedule,
                errorMap,
            );

            // occurence type must be set to TEMPLATE
            if (identity.occurrenceType !== OCCURRENCE_TYPES.TEMPLATE) {
                errorMap.addError('INCONSISTENT_STATE', undefined, [
                    'occurrenceState',
                ]);
            }

            // occurence state must be null or undefined
            if (
                identity.occurrenceState !== null &&
                identity.occurrenceState !== undefined
            ) {
                errorMap.addError('INCONSISTENT_STATE', undefined, [
                    'occurrenceState',
                ]);
            }
        }

        return errorMap;
    }

    /**
     * `orderedItems` is the full set (see `OrderMenuItemRowDto`). Each row is
     * reported at its index: an `id` on create is `INCONSISTENT_STATE`, an
     * `id` that isn't a current item of this order is `INVALID_REFERENCE`,
     * the row's own fields and contained rows are checked by
     * `validateOrderMenuItemRow`, and rows sharing a menu item and size are
     * `DUPLICATE_ITEMS` with their `indexes`.
     */
    private async validateOrderedItems(
        identity: OrderValidatorIdentity,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const rows = identity.orderedItems ?? [];
        const currentById = new Map(
            identity.currentOrderedItems.map((item) => [item.id, item]),
        );

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const current: CurrentOrderMenuItem | undefined =
                row.id != null ? currentById.get(row.id) : undefined;
            if (row.id != null && !current) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    identity.isCreate
                        ? 'INCONSISTENT_STATE'
                        : 'INVALID_REFERENCE',
                    undefined,
                    ['id'],
                    { value: row.id },
                );
                errorMap.addChild('orderedItems', rowErrors);
            }

            await validateOrderMenuItemRow({
                field: 'orderedItems',
                index,
                row,
                current,
                businessId: identity.businessId,
                repos: {
                    menuItemRepo: this.menuItemRepo,
                    menuItemSizeRepo: this.menuItemSizeRepo,
                    menuItemContainerItemRepo: this.menuItemContainerItemRepo,
                },
                errorMap,
            });
        }

        this.helper.enforceNoDuplicateRows(
            rows,
            orderMenuItemKey,
            'orderedItems',
            errorMap,
        );
    }

    /** The UI locks Square-owned data on a linked order, so a change is an anomaly. */
    private enforceSquareOwnership(
        violations: SquareOwnershipViolations | undefined,
        errorMap: ValidationErrorMap,
    ): void {
        if (!violations) return;
        if (violations.fields.length) {
            errorMap.addError('IMMUTABLE_FIELD', undefined, violations.fields);
        }
        if (violations.removedLineIds.length) {
            errorMap.addError('IMMUTABLE_FIELD', violations.removedLineIds, [
                'orderedItems',
            ]);
        }
        for (const line of violations.changedLines) {
            const child = ValidationErrorMap.forRow(line.index, line.id);
            child.addError('IMMUTABLE_FIELD', undefined, line.fields);
            errorMap.addChild('orderedItems', child);
        }
    }

    /**
     * On a staff update of a Square-linked order, what it changes of the
     * Square-owned data. Square's own writers (ingest, line conversion) set
     * `squareSystemWriter` and aren't checked.
     */
    private async resolveSquareOwnership(
        dto: CreateOrderDto | UpdateOrderDto,
        id: number | string,
    ): Promise<SquareOwnershipViolations | undefined> {
        if (
            typeof id !== 'number' ||
            this.requestContextService.get<boolean>('squareSystemWriter')
        ) {
            return undefined;
        }
        const squareLineIds = await this.squareStatus.squareLineIds(id);
        if (!squareLineIds) return undefined;
        const current = await this.repo.findOne({
            where: { id },
            relations: [
                'orderedItems',
                'orderedItems.menuItem',
                'orderedItems.size',
                'orderedItems.containerOrderMenuItems',
                'orderedItems.containerOrderMenuItems.containedMenuItem',
                'orderedItems.containerOrderMenuItems.containedItemSize',
            ],
        });
        return current
            ? squareOwnershipViolations(current, squareLineIds, dto)
            : undefined;
    }

    /**
     * The business of the order's location: the stored location on update
     * (location is immutable), the DTO's on create. Undefined when there is
     * no location or it doesn't exist.
     */
    private async resolveLocationBusinessId(
        locationId: number | undefined,
    ): Promise<number | undefined> {
        if (locationId == null) return undefined;
        const location = await this.locationRepo.findOne({
            where: { id: locationId },
            select: { id: true, businessId: true },
            loadEagerRelations: false,
        });
        return location?.businessId;
    }

    public async resolveIdentity(
        dto: CreateOrderDto | UpdateOrderDto,
        id: number | string,
    ): Promise<OrderValidatorIdentity> {
        // the current items and their contained items, for the row id checks
        let currentOrderedItems: CurrentOrderMenuItem[] = [];
        if (typeof id === 'number' && dto.orderedItems !== undefined) {
            const items = await this.orderItemRepo.find({
                where: { parentOrder: { id } },
                select: { id: true, containerOrderMenuItems: { id: true } },
                relations: { containerOrderMenuItems: true },
                loadEagerRelations: false,
            });
            currentOrderedItems = items.map((item) => ({
                id: item.id,
                containerItemIds: (item.containerOrderMenuItems ?? []).map(
                    (c) => c.id,
                ),
            }));
        }

        let recurrenceSchedule:
            | RecurringOrderScheduleValidatorIdentity
            | undefined;
        if (dto.recurrenceSchedule) {
            const id =
                'id' in dto.recurrenceSchedule
                    ? dto.recurrenceSchedule.id
                    : dto.recurrenceSchedule.createId;
            recurrenceSchedule =
                await this.recurringOrderScheduleValidator.resolveIdentity(
                    dto.recurrenceSchedule,
                    id,
                );
        }

        const existingLocationId =
            typeof id === 'number'
                ? (
                      await this.repo.findOne({
                          where: { id },
                          select: { id: true, locationId: true },
                      })
                  )?.locationId
                : undefined;

        return {
            recipient: dto.recipient,
            fulfillmentDate: dto.fulfillmentDate,
            fulfillmentType: dto.fulfillmentType,
            fulfillmentContactName: dto.fulfillmentContactName,
            deliveryAddress: dto.deliveryAddress,
            phoneNumber: dto.phoneNumber,
            email: dto.email,
            note: dto.note,
            isFrozen: dto.isFrozen,
            isWeekly: dto.isWeekly,
            weeklyFulfillment: dto.weeklyFulfillment,
            categoryId: dto.categoryId,
            locationId: dto.locationId,
            existingLocationId,
            businessId: await this.resolveLocationBusinessId(
                existingLocationId ?? dto.locationId,
            ),
            orderedItems: dto.orderedItems,
            currentOrderedItems,
            isCreate: typeof id !== 'number',
            templateOrderId:
                'templateOrderId' in dto
                    ? (dto.templateOrderId ?? undefined)
                    : undefined,
            occurrenceType: dto.occurrenceType,
            occurrenceState: dto.occurrenceState,
            recurrenceSchedule,
            squareOwnershipViolations: await this.resolveSquareOwnership(
                dto,
                id,
            ),
        } as OrderValidatorIdentity;
    }
}
