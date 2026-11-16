import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { DynamicPropertyConfigService } from '../../dynamic-properties/services/dynamic-property-config.service';
import {
    HolderEntityType,
    ValueType,
} from '../../dynamic-properties/entities/dynamic-property-config.entity';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { NestedCreateMenuItemContainerItemDto } from '../dto/menu-item-container-item/nested-create-menu-item-container-item.dto';
import { CreateMenuItemDto } from '../dto/menu-item/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/menu-item/update-menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem, MenuItemEntity } from '../entities/menu-item.entity';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';
import { MenuItemContainerItemValidatorIdentity } from './identities/menu-item-container-item.validator.identity.interface';
import { MenuItemValidatorIdentity } from './identities/menu-item.validator.identity.interface';
import { MenuItemContainerItemValidator } from './menu-item-container-item.validator';

/**
 * A menu item belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its category and sizes must be in the same business
 * (`helper.enforceSameBusiness`), and so must each container line's contained
 * item and size (checked by `MenuItemContainerItemValidator`, which gets the
 * item's business).
 */
@Injectable()
export class MenuItemValidator extends ValidatorBase<
    MenuItemEntity,
    MenuItemValidatorIdentity
> {
    constructor(
        @InjectRepository(MenuItem)
        private readonly repo: Repository<MenuItem>,

        private readonly menuItemContainerValidator: MenuItemContainerItemValidator,

        @InjectRepository(MenuItemSize)
        private readonly menuItemSizeRepo: Repository<MenuItemSize>,

        @InjectRepository(MenuItemCategory)
        private readonly categoryRepo: Repository<MenuItemCategory>,

        @InjectRepository(MenuItemContainerItem)
        private readonly containerItemRepo: Repository<MenuItemContainerItem>,

        private readonly configService: DynamicPropertyConfigService,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'MenuItem', requestContextService);
    }

    protected async validateIdentity(
        identity: MenuItemValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            identity,
            this.businessRepo,
            errorMap,
        );

        const businessId = identity.existingBusinessId ?? identity.businessId;
        if (identity.name && businessId != null) {
            await this.helper.enforceUnique(
                identity.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId },
            );
        }

        await this.helper.enforceSameBusiness(
            businessId,
            [
                {
                    field: 'category',
                    repo: this.categoryRepo,
                    id: identity.categoryId,
                },
                ...(identity.sizeIds ?? []).map((sizeId) => ({
                    field: 'sizes' as const,
                    repo: this.menuItemSizeRepo,
                    id: sizeId,
                })),
            ],
            errorMap,
        );

        if (
            identity.variableMaxAmount !== undefined &&
            identity.variableMaxAmount !== null
        ) {
            this.helper.enforcePositive(
                identity.variableMaxAmount,
                'variableMaxAmount',
                errorMap,
            );
        }

        if (identity.containerMenuItems && identity.containerMenuItems.length) {
            if (identity.type !== MENU_ITEM_TYPES.CONTAINER) {
                errorMap.addError('INCONSISTENT_STATE', undefined, ['type']);
            }

            await this.helper.enforceNestedOwnership(
                identity.containerMenuItems,
                id,
                this.containerItemRepo,
                'parentMenuItem',
                'containerMenuItems',
                errorMap,
            );

            // validate no duplicates
            this.helper.enforceNoDuplicateElements(
                identity.containerMenuItems,
                (item) => ({
                    id: item.id ?? item.createId,
                    identity: `${item.containedMenuItemId}:${item.containedItemSizeId}:${item.parentItemSizeId}`,
                }),
                'containerMenuItems',
                errorMap,
            );

            // if variable max amount is set, validate container item quantities match variable max amount
            if (
                identity.variableMaxAmount !== undefined &&
                identity.variableMaxAmount !== null
            ) {
                for (const containerItem of identity.containerMenuItems) {
                    if (containerItem.quantity !== identity.variableMaxAmount) {
                        const id = containerItem.id ?? containerItem.createId;
                        if (id == null) throw new Error('id is required');
                        const childErrorMap = new ValidationErrorMap(id);
                        childErrorMap.addError('OUT_OF_RANGE', undefined, [
                            'quantity',
                        ]);
                        errorMap.addChild('containerMenuItems', childErrorMap);
                    }
                }
            }

            for (const containerItem of identity.containerMenuItems) {
                // validate contained menu item is not the same as the parent menu item
                if (containerItem.containedMenuItemId === identity.id) {
                    errorMap.addError('INCONSISTENT_STATE', undefined, [
                        'containedMenuItem',
                    ]);
                }

                // nested validator call
                await this.menuItemContainerValidator.validateNestedIdentity(
                    'containerMenuItems',
                    { ...containerItem, businessId },
                    errorMap,
                );
            }
        }

        if (
            identity.dynamicProperties &&
            identity.dynamicProperties.length > 0
        ) {
            const effectiveCategoryId =
                identity.categoryId !== undefined
                    ? identity.categoryId
                    : identity.existingCategoryId;

            for (const dp of identity.dynamicProperties) {
                const childErrorMap = new ValidationErrorMap(dp.configId);

                const config = await this.configService.findConfigById(
                    dp.configId,
                );
                if (!config) {
                    childErrorMap.addError(
                        'REFERENCE_NOT_FOUND',
                        undefined,
                        ['configId'],
                        { value: dp.configId },
                    );
                    errorMap.addChild('dynamicProperties', childErrorMap);
                    continue;
                }

                if (config.holderEntityType !== HolderEntityType.MenuItem) {
                    childErrorMap.addError(
                        'INVALID_REFERENCE',
                        undefined,
                        ['configId'],
                        { value: dp.configId },
                    );
                    errorMap.addChild('dynamicProperties', childErrorMap);
                    continue;
                }

                if (config.holderCategory !== null) {
                    if (
                        effectiveCategoryId == null ||
                        config.holderCategory.id !== effectiveCategoryId
                    ) {
                        childErrorMap.addError(
                            'INVALID_REFERENCE',
                            undefined,
                            ['configId'],
                            { value: dp.configId },
                        );
                        errorMap.addChild('dynamicProperties', childErrorMap);
                        continue;
                    }
                }

                if (
                    config.valueType === ValueType.EntityReference &&
                    dp.value !== null
                ) {
                    const valueEntityId = parseInt(dp.value, 10);
                    const valueEntity = await this.repo.findOne({
                        where: { id: valueEntityId },
                    });

                    if (!valueEntity) {
                        childErrorMap.addError(
                            'REFERENCE_NOT_FOUND',
                            undefined,
                            ['value'],
                            { value: valueEntityId },
                        );
                        errorMap.addChild('dynamicProperties', childErrorMap);
                        continue;
                    }

                    if (config.valueEntityCategory !== null) {
                        if (
                            !valueEntity.category ||
                            valueEntity.category.id !==
                                config.valueEntityCategory.id
                        ) {
                            childErrorMap.addError(
                                'INVALID_REFERENCE',
                                undefined,
                                ['value'],
                                { value: valueEntityId },
                            );
                            errorMap.addChild(
                                'dynamicProperties',
                                childErrorMap,
                            );
                        }
                    }
                }
            }
        }

        if (id !== 'root' && identity.categoryId !== undefined) {
            if (identity.categoryId !== identity.existingCategoryId) {
                const hasStale =
                    await this.configService.hasStaleDynamicPropertyValues(
                        id as number,
                        identity.categoryId ?? null,
                    );
                if (hasStale) {
                    errorMap.addError('CONFLICTING_VALUES', undefined, [
                        'categoryId',
                    ]);
                }
            }
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateMenuItemDto | UpdateMenuItemDto,
        id: number | string,
    ): Promise<MenuItemValidatorIdentity> {
        const containerItemIdentities: MenuItemContainerItemValidatorIdentity[] =
            [];
        if (dto.containerMenuItems && dto.containerMenuItems.length) {
            for (const containerItem of dto.containerMenuItems) {
                const itemId =
                    containerItem instanceof
                    NestedCreateMenuItemContainerItemDto
                        ? containerItem.createId
                        : containerItem.id;
                containerItemIdentities.push(
                    await this.menuItemContainerValidator.resolveIdentity(
                        containerItem,
                        itemId,
                    ),
                );
            }
        }

        let existingCategoryId: number | null | undefined = undefined;
        if (id !== 'root') {
            const existing = await this.repo.findOne({
                where: { id: id as number },
            });
            existingCategoryId = existing?.category?.id ?? null;
        }

        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            type: dto.type,
            categoryId: dto.categoryId,
            sizeIds: dto.sizeIds,
            containerMenuItems: containerItemIdentities,
            variableMaxAmount: dto.variableMaxAmount,
            dynamicProperties: dto.dynamicProperties,
            existingCategoryId,
        } as MenuItemValidatorIdentity;
    }
}
