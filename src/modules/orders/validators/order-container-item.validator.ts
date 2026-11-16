import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NestedValidatorBase } from '../../../common/base/nested-validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../../menu-items/utils/menu-item-type';
import { Location } from '../../locations/entities/location.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateOrderContainerItemDto } from '../dto/order-container-item/create-order-container-item.dto';
import { NestedCreateOrderContainerItemDto } from '../dto/order-container-item/nested-create-order-container-item.dto';
import { NestedUpdateOrderContainerItemDto } from '../dto/order-container-item/nested-update-order-container-item.dto';
import { UpdateOrderContainerItemDto } from '../dto/order-container-item/update-order-container-item.dto';
import {
    OrderContainerItem,
    OrderContainerItemEntity,
} from '../entities/order-container-item.entity';
import { OrderMenuItem } from '../entities/order-menu-item.entity';
import { OrderContainerItemValidatorIdentity } from './identities/order-container-item.validator.identity.interface';

/**
 * A container item has no business of its own: its contained item and size
 * must be in the business of the order's location (`identity.businessId`
 * from `OrderMenuItemValidator`, or read from `parentOrderMenuItemId` / the
 * stored item).
 */
@Injectable()
export class OrderContainerItemValidator extends NestedValidatorBase<
    OrderContainerItemEntity,
    OrderContainerItemValidatorIdentity
> {
    constructor(
        @InjectRepository(OrderContainerItem)
        private readonly orderContainerItemRepo: Repository<OrderContainerItem>,

        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,

        @InjectRepository(MenuItemSize)
        private readonly menuItemSizeRepo: Repository<MenuItemSize>,

        @InjectRepository(OrderMenuItem)
        private readonly orderMenuItemRepo: Repository<OrderMenuItem>,

        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,
        requestContextService: RequestContextService,
    ) {
        super(
            orderContainerItemRepo,
            'OrderContainerItem',
            requestContextService,
        );
    }

    public async resolveIdentity(
        dto:
            | CreateOrderContainerItemDto
            | UpdateOrderContainerItemDto
            | NestedCreateOrderContainerItemDto
            | NestedUpdateOrderContainerItemDto,
        _id: number | string,
    ): Promise<OrderContainerItemValidatorIdentity> {
        const containedMenuItem = await this.menuItemRepo.findOne({
            where: { id: dto.containedMenuItemId },
        });
        if (!containedMenuItem) {
            throw new Error('Contained menu item not found');
        }

        return {
            id:
                dto instanceof NestedUpdateOrderContainerItemDto
                    ? dto.id
                    : undefined,
            createId:
                dto instanceof NestedCreateOrderContainerItemDto
                    ? dto.createId
                    : undefined,
            containedMenuItemId: dto.containedMenuItemId,
            containedItemSizeId: dto.containedItemSizeId,
            quantity: dto.quantity,
            parentOrderMenuItemId:
                dto instanceof CreateOrderContainerItemDto
                    ? dto.parentOrderMenuItemId
                    : undefined,
            containedMenuItemType: containedMenuItem.type,
        };
    }

    /**
     * OrderMenuItem validator checks that contained item and size is valid in parent container, and checks that variable max amount is respected
     */
    protected async validateIdentity(
        identity: OrderContainerItemValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        // validate parent order menu item exists
        if (identity.parentOrderMenuItemId !== undefined) {
            await this.helper.enforceExists(
                identity.parentOrderMenuItemId,
                this.orderMenuItemRepo,
                'parentOrderMenuItem',
                errorMap,
            );
        }

        // validate quantity is positive
        if (identity.quantity !== undefined) {
            this.helper.enforcePositive(
                identity.quantity,
                'quantity',
                errorMap,
            );
        }

        const businessId =
            identity.businessId ??
            (await this.resolveParentBusinessId(identity, id));

        // The contained item and size must be in the business of the order's
        // location. With no known business (parent line missing), only
        // existence is checked.
        if (businessId != null) {
            await this.helper.enforceSameBusiness(
                businessId,
                [
                    {
                        field: 'containedMenuItem',
                        repo: this.menuItemRepo,
                        id: identity.containedMenuItemId,
                    },
                    {
                        field: 'containedItemSize',
                        repo: this.menuItemSizeRepo,
                        id: identity.containedItemSizeId,
                    },
                ],
                errorMap,
            );
        } else {
            if (identity.containedItemSizeId !== undefined) {
                await this.helper.enforceExists(
                    identity.containedItemSizeId,
                    this.menuItemSizeRepo,
                    'containedItemSize',
                    errorMap,
                );
            }
            if (identity.containedMenuItemId !== undefined) {
                await this.helper.enforceExists(
                    identity.containedMenuItemId,
                    this.menuItemRepo,
                    'containedMenuItem',
                    errorMap,
                );
            }
        }

        // validate contained item is single
        if (identity.containedMenuItemType !== MENU_ITEM_TYPES.SINGLE) {
            errorMap.addError('INCONSISTENT_STATE', undefined, [
                'containedMenuItem',
            ]);
        }

        return errorMap;
    }

    /**
     * The business of the order's location, when no parent validator
     * supplied one: from `parentOrderMenuItemId` on a standalone create, or
     * from the stored item on a standalone update.
     */
    private async resolveParentBusinessId(
        identity: OrderContainerItemValidatorIdentity,
        id: number | string,
    ): Promise<number | undefined> {
        let locationId: number | undefined;
        if (identity.parentOrderMenuItemId !== undefined) {
            locationId = (
                await this.orderMenuItemRepo.findOne({
                    where: { id: identity.parentOrderMenuItemId },
                    select: { id: true, locationId: true },
                    loadEagerRelations: false,
                })
            )?.locationId;
        } else if (typeof id === 'number') {
            locationId = (
                await this.orderContainerItemRepo.findOne({
                    where: { id },
                    select: { id: true, locationId: true },
                    loadEagerRelations: false,
                })
            )?.locationId;
        }
        if (locationId == null) return undefined;
        return (
            await this.locationRepo.findOne({
                where: { id: locationId },
                select: { id: true, businessId: true },
                loadEagerRelations: false,
            })
        )?.businessId;
    }
}
