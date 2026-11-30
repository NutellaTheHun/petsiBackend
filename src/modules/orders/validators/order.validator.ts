import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidatorIdentityBaseInterface } from '../../../common/base/validator-identity.base.interface';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Location } from '../../locations/entities/location.entity';
import { MenuItemContainerItem } from '../../menu-items/entities/menu-item-container-item.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { OrderDto } from '../dto/order/order.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { Order, OrderEntity } from '../entities/order.entity';
import { OrderSquareStatusService } from '../services/order-square-status.service';
import { OCCURRENCE_TYPES } from '../utils/occurence-types';
import {
    CurrentOrderMenuItem,
    orderMenuItemKey,
    validateOrderMenuItemRow,
} from '../utils/order-item-rows';
import { validateRecurrenceSchedule } from '../utils/recurrence-schedule';
import {
    squareOwnershipViolations,
    SquareOwnershipViolations,
} from '../utils/square-ownership';

/**
 * What `OrderValidator` checks an order request against: the stored order
 * (update), the business of the order's location, and on a staff update of
 * a Square-linked order its Square-derived item ids.
 */
export interface OrderValidatorContext extends ValidatorContext<Order> {
    /** Business of the order's location (the stored one on update). */
    readonly businessId?: number;
    /** True on update of an order linked to a Square order (not detached). */
    readonly squareLinked?: boolean;
    /**
     * Square-derived item ids of a linked order, on a staff update only
     * (not set for Square's own writers, `squareSystemWriter`).
     */
    readonly squareLineIds?: ReadonlySet<number>;
}

@Injectable()
export class OrderValidator extends ValidatorBase<
    OrderEntity,
    // the helper's field checks run on the DTO itself
    OrderDto & ValidatorIdentityBaseInterface,
    OrderValidatorContext
> {
    constructor(
        @InjectRepository(Order)
        repo: Repository<Order>,

        @InjectRepository(OrderCategory)
        private readonly orderCategoryRepo: Repository<OrderCategory>,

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

    /**
     * Adds the business of the order's location (the stored location on
     * update, since it's immutable), whether the stored order is linked to
     * Square and, on a staff update of a linked order, its Square line ids.
     */
    protected async loadContext(
        dto: OrderDto,
        base: ValidatorContext<Order>,
    ): Promise<OrderValidatorContext> {
        const { stored } = base;
        const businessId = await this.resolveLocationBusinessId(
            stored?.locationId ?? dto.locationId,
        );
        // null when the order isn't linked (never imported, or detached)
        const lineIds = stored
            ? await this.squareStatus.squareLineIds(stored.id)
            : null;
        const squareLineIds =
            lineIds &&
            !this.requestContextService.get<boolean>('squareSystemWriter')
                ? lineIds
                : undefined;
        return { ...base, businessId, squareLinked: !!lineIds, squareLineIds };
    }

    /**
     * The whole order sent is judged, so cross-field rules (a delivery order
     * needs an address and phone number) see echoed values too.
     */
    protected async validateRequest(
        dto: OrderDto,
        ctx: OrderValidatorContext,
    ): Promise<ValidationErrorMap> {
        const { stored, businessId, squareLinked, squareLineIds } = ctx;
        const errorMap = new ValidationErrorMap(stored?.id ?? 'root');

        this.helper.enforceUnchanged(
            stored?.locationId,
            dto.locationId,
            'locationId',
            errorMap,
        );

        if (stored && squareLineIds) {
            this.enforceSquareOwnership(
                squareOwnershipViolations(stored, squareLineIds, dto),
                errorMap,
            );
        }

        // The category must be in the business of the order's location.
        // null means none: nothing to look up. With no known business
        // (location missing), only existence is checked.
        if (businessId != null) {
            await this.helper.enforceSameBusiness(
                businessId,
                [
                    {
                        field: 'category',
                        repo: this.orderCategoryRepo,
                        id: dto.categoryId,
                    },
                ],
                errorMap,
            );
        } else if (dto.categoryId != null) {
            await this.helper.enforceExists(
                dto.categoryId,
                this.orderCategoryRepo,
                'category',
                errorMap,
            );
        }

        this.helper.enforceConditionalRequired(
            dto,
            'fulfillmentType',
            'delivery',
            ['deliveryAddress', 'phoneNumber'],
            errorMap,
        );

        await this.validateOrderedItems(dto, stored, businessId, errorMap);

        // A single nullable child: an object is the full schedule (no id to
        // check). The recurrence fields are derived from it, so a schedule
        // only fits an order that can become a template: not a generated or
        // modified occurrence, and not an order linked to a Square order
        // (a detached one may).
        if (dto.recurrenceSchedule) {
            validateRecurrenceSchedule(
                'recurrenceSchedule',
                dto.recurrenceSchedule,
                errorMap,
            );
            if (
                stored?.occurrenceType === OCCURRENCE_TYPES.OCCURRENCE ||
                squareLinked
            ) {
                errorMap.addError('INCONSISTENT_STATE', undefined, [
                    'recurrenceSchedule',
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
        dto: OrderDto,
        stored: Order | undefined,
        businessId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const rows = dto.orderedItems;
        const currentById = new Map<number, CurrentOrderMenuItem>(
            (stored?.orderedItems ?? []).map((item) => [
                item.id,
                {
                    id: item.id,
                    containerItemIds: (item.containerOrderMenuItems ?? []).map(
                        (c) => c.id,
                    ),
                },
            ]),
        );

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const current: CurrentOrderMenuItem | undefined =
                row.id != null ? currentById.get(row.id) : undefined;
            if (row.id != null && !current) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    !stored ? 'INCONSISTENT_STATE' : 'INVALID_REFERENCE',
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
                businessId,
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

    /** The business of a location; undefined when there is none or it doesn't exist. */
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
}
