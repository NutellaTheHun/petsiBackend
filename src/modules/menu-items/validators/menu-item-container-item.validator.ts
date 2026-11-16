import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NestedValidatorBase } from '../../../common/base/nested-validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateMenuItemContainerItemDto } from '../dto/menu-item-container-item/create-menu-item-container-item.dto';
import { NestedCreateMenuItemContainerItemDto } from '../dto/menu-item-container-item/nested-create-menu-item-container-item.dto';
import { NestedUpdateMenuItemContainerItemDto } from '../dto/menu-item-container-item/nested-update-menu-item-container-item.dto';
import { UpdateMenuItemContainerItemDto } from '../dto/menu-item-container-item/update-menu-item-container-item.dto';
import {
    MenuItemContainerItem,
    MenuItemContainerItemEntity,
} from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem } from '../entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';
import { MenuItemContainerItemValidatorIdentity } from './identities/menu-item-container-item.validator.identity.interface';

/**
 * A container line has no business of its own: its contained item and size
 * must be in the parent menu item's business (`identity.businessId` from
 * `MenuItemValidator`, or read from `parentMenuItemId` / the stored line).
 */
@Injectable()
export class MenuItemContainerItemValidator extends NestedValidatorBase<
    MenuItemContainerItemEntity,
    MenuItemContainerItemValidatorIdentity
> {
    constructor(
        @InjectRepository(MenuItemContainerItem)
        private readonly containerItemRepo: Repository<MenuItemContainerItem>,

        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,

        @InjectRepository(MenuItemSize)
        private readonly menuItemSizeRepo: Repository<MenuItemSize>,
        requestContextService: RequestContextService,
    ) {
        super(
            containerItemRepo,
            'MenuItemContainerItem',
            requestContextService,
        );
    }

    public async resolveIdentity(
        dto:
            | CreateMenuItemContainerItemDto
            | UpdateMenuItemContainerItemDto
            | NestedCreateMenuItemContainerItemDto
            | NestedUpdateMenuItemContainerItemDto,
        _id: number | string,
    ): Promise<MenuItemContainerItemValidatorIdentity> {
        return {
            id:
                dto instanceof NestedUpdateMenuItemContainerItemDto
                    ? dto.id
                    : undefined,
            createId:
                dto instanceof NestedCreateMenuItemContainerItemDto
                    ? dto.createId
                    : undefined,
            containedMenuItemId: dto.containedMenuItemId,
            containedItemSizeId: dto.containedItemSizeId,
            quantity: dto.quantity,
            parentMenuItemId:
                dto instanceof CreateMenuItemContainerItemDto
                    ? dto.parentMenuItemId
                    : undefined,
            parentItemSizeId:
                dto instanceof CreateMenuItemContainerItemDto ||
                dto instanceof NestedCreateMenuItemContainerItemDto
                    ? dto.parentItemSizeId
                    : undefined,
        };
    }

    protected async validateIdentity(
        identity: MenuItemContainerItemValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        const businessId =
            identity.businessId ??
            (await this.resolveParentBusinessId(identity, id));

        // The contained item and size must be in the parent menu item's
        // business. With no known business (parent missing), only existence
        // is checked.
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
            if (identity.containedItemSizeId != null) {
                await this.helper.enforceExists(
                    identity.containedItemSizeId,
                    this.menuItemSizeRepo,
                    'containedItemSize',
                    errorMap,
                );
            }
            if (identity.containedMenuItemId != null) {
                await this.helper.enforceExists(
                    identity.containedMenuItemId,
                    this.menuItemRepo,
                    'containedMenuItem',
                    errorMap,
                );
            }
        }

        if (identity.containedMenuItemId !== undefined) {
            // validate is single
            await this.helper.enforcePropertyState(
                identity.containedMenuItemId,
                'type',
                MENU_ITEM_TYPES.SINGLE,
                this.menuItemRepo,
                errorMap,
            );
        }

        if (identity.parentItemSizeId !== undefined) {
            // validate exists
            await this.helper.enforceExists(
                identity.parentItemSizeId,
                this.menuItemSizeRepo,
                'parentItemSize',
                errorMap,
            );
        }

        if (identity.parentMenuItemId !== undefined) {
            // validate exists
            await this.helper.enforceExists(
                identity.parentMenuItemId,
                this.menuItemRepo,
                'parentMenuItem',
                errorMap,
            );
            // validate is container
            await this.helper.enforcePropertyState(
                identity.parentMenuItemId,
                'type',
                MENU_ITEM_TYPES.CONTAINER,
                this.menuItemRepo,
                errorMap,
            );
        }

        if (identity.quantity !== undefined) {
            // must be greater than 0
            this.helper.enforcePositive(
                identity.quantity,
                'quantity',
                errorMap,
            );
        }

        // validate contained item / size combination
        if (identity.containedItemSizeId && identity.containedMenuItemId) {
            await this.helper.enforceValidSize(
                identity.containedItemSizeId,
                identity.containedMenuItemId,
                this.menuItemRepo,
                'sizes',
                'containedItemSize',
                errorMap,
            );
        }

        // validate parent item / size combination
        if (identity.parentItemSizeId && identity.parentMenuItemId) {
            await this.helper.enforceValidSize(
                identity.parentItemSizeId,
                identity.parentMenuItemId,
                this.menuItemRepo,
                'sizes',
                'parentItemSize',
                errorMap,
            );
        }

        return errorMap;
    }

    /**
     * The business of the line's parent menu item, when no parent validator
     * supplied one: from `parentMenuItemId` on a standalone create, or from
     * the stored line on a standalone update.
     */
    private async resolveParentBusinessId(
        identity: MenuItemContainerItemValidatorIdentity,
        id: number | string,
    ): Promise<number | undefined> {
        if (identity.parentMenuItemId !== undefined) {
            const parent = await this.menuItemRepo.findOne({
                where: { id: identity.parentMenuItemId },
                select: { id: true, businessId: true },
                loadEagerRelations: false,
            });
            return parent?.businessId;
        }
        if (typeof id === 'number') {
            const line = await this.containerItemRepo.findOne({
                where: { id },
                relations: { parentMenuItem: true },
                loadEagerRelations: false,
            });
            return line?.parentMenuItem?.businessId;
        }
        return undefined;
    }
}
