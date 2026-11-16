import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Location } from '../../locations/entities/location.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { NestedCreateOrderMenuItemDto } from '../dto/order-menu-item/nested-create-order-menu-item.dto';
import { CreateOrderDto } from '../dto/order/create-order.dto';
import { UpdateOrderDto } from '../dto/order/update-order.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { Order, OrderEntity } from '../entities/order.entity';
import { RecurringOrderSchedule } from '../entities/recurring-order-schedule.entity';
import { OrderSquareStatusService } from '../services/order-square-status.service';
import { OCCURRENCE_TYPES } from '../utils/occurence-types';
import {
    squareOwnershipViolations,
    SquareOwnershipViolations,
} from '../utils/square-ownership';
import { OrderMenuItemValidatorIdentity } from './identities/order-menu-item.validator.identity.interface';
import { OrderValidatorIdentity } from './identities/order.validator.identity.interface';
import { RecurringOrderScheduleValidatorIdentity } from './identities/recurring-order-schedule.identity.interface';
import { OrderMenuItemValidator } from './order-menu-item.validator';
import { RecurringOrderScheduleValidator } from './recurring-order-schedule.validator';

@Injectable()
export class OrderValidator extends ValidatorBase<
    OrderEntity,
    OrderValidatorIdentity
> {
    constructor(
        @InjectRepository(Order)
        private readonly repo: Repository<Order>,

        private readonly orderItemValidator: OrderMenuItemValidator,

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

        if (identity.orderedItems && identity.orderedItems.length > 0) {
            await this.helper.enforceNestedOwnership(
                identity.orderedItems,
                id,
                this.orderItemRepo,
                'parentOrder',
                'orderedItems',
                errorMap,
            );

            // Check Duplicates
            this.helper.enforceNoDuplicateElements(
                identity.orderedItems,
                (item) => ({
                    id: item.id ?? item.createId,
                    identity: `${item.menuItemId}:${item.sizeId}`,
                }),
                'orderedItems',
                errorMap,
            );

            // Nested Validator Call
            for (const item of identity.orderedItems) {
                await this.orderItemValidator.validateNestedIdentity(
                    'orderedItems',
                    { ...item, businessId: identity.businessId },
                    errorMap,
                );
            }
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
            const child = new ValidationErrorMap(line.id);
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
        const orderedItems: OrderMenuItemValidatorIdentity[] = [];
        if (dto.orderedItems && dto.orderedItems.length) {
            for (const item of dto.orderedItems) {
                const itemId =
                    item instanceof NestedCreateOrderMenuItemDto
                        ? item.createId
                        : item.id;
                orderedItems.push(
                    await this.orderItemValidator.resolveIdentity(item, itemId),
                );
            }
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
            orderedItems: orderedItems,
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
