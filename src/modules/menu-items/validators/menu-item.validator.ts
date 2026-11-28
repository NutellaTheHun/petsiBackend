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
import { CreateMenuItemDto } from '../dto/menu-item/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/menu-item/update-menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem, MenuItemEntity } from '../entities/menu-item.entity';
import {
    menuItemContainerItemKey,
    validateMenuItemContainerItemRow,
} from '../utils/menu-item-container-item-row';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';
import { MenuItemValidatorIdentity } from './identities/menu-item.validator.identity.interface';

/**
 * A menu item belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its category and sizes must be in the same business
 * (`helper.enforceSameBusiness`), and so must each container line's contained
 * item and size.
 *
 * `containerMenuItems` is the full set (see `MenuItemContainerItemRowDto`).
 * Each row is reported at its index: an `id` on create is
 * `INCONSISTENT_STATE`, an `id` that isn't a current line of this menu item
 * is `INVALID_REFERENCE`, a row's own field errors come from
 * `validateMenuItemContainerItemRow`, and rows sharing a container size,
 * contained item and contained size are `DUPLICATE_ITEMS` with their
 * `indexes`. Lines on a non-container are `INCONSISTENT_STATE` on `type`.
 */
@Injectable()
export class MenuItemValidator extends ValidatorBase<
    MenuItemEntity,
    MenuItemValidatorIdentity
> {
    constructor(
        @InjectRepository(MenuItem)
        private readonly repo: Repository<MenuItem>,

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

        if (identity.containerMenuItems !== undefined) {
            await this.validateContainerMenuItems(
                identity,
                businessId,
                typeof id === 'number' ? id : undefined,
                errorMap,
            );
        }

        if (
            identity.dynamicProperties &&
            identity.dynamicProperties.length > 0
        ) {
            const effectiveCategoryId =
                identity.categoryId !== undefined
                    ? identity.categoryId
                    : identity.existingCategoryId;

            for (const [index, dp] of identity.dynamicProperties.entries()) {
                const childErrorMap = ValidationErrorMap.forRow(index);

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

    private async validateContainerMenuItems(
        identity: MenuItemValidatorIdentity,
        businessId: number | null | undefined,
        menuItemId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const rows = identity.containerMenuItems ?? [];
        if (rows.length && identity.type !== MENU_ITEM_TYPES.CONTAINER) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['type']);
        }

        const currentIds = new Set(identity.currentContainerMenuItemIds);
        const parentSizeIds =
            identity.sizeIds ?? identity.existingSizeIds ?? [];
        const variableMaxAmount =
            identity.variableMaxAmount !== undefined
                ? identity.variableMaxAmount
                : identity.existingVariableMaxAmount;

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const ownedId =
                row.id != null && currentIds.has(row.id) ? row.id : undefined;
            if (row.id != null && ownedId === undefined) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    identity.isCreate
                        ? 'INCONSISTENT_STATE'
                        : 'INVALID_REFERENCE',
                    undefined,
                    ['id'],
                    { value: row.id },
                );
                errorMap.addChild('containerMenuItems', rowErrors);
            }

            await validateMenuItemContainerItemRow({
                field: 'containerMenuItems',
                index,
                row,
                current: ownedId !== undefined ? { id: ownedId } : undefined,
                menuItemId,
                businessId,
                parentSizeIds,
                variableMaxAmount,
                menuItemRepo: this.repo,
                menuItemSizeRepo: this.menuItemSizeRepo,
                errorMap,
            });
        }

        this.helper.enforceNoDuplicateRows(
            rows,
            menuItemContainerItemKey,
            'containerMenuItems',
            errorMap,
        );
    }

    public async resolveIdentity(
        dto: CreateMenuItemDto | UpdateMenuItemDto,
        id: number | string,
    ): Promise<MenuItemValidatorIdentity> {
        let existingCategoryId: number | null | undefined = undefined;
        let existingSizeIds: number[] | undefined = undefined;
        let existingVariableMaxAmount: number | null | undefined = undefined;
        let currentContainerMenuItemIds: number[] = [];
        if (typeof id === 'number') {
            const existing = await this.repo.findOne({
                where: { id },
                relations: { sizes: true },
            });
            existingCategoryId = existing?.category?.id ?? null;
            existingSizeIds = existing?.sizes?.map((s) => s.id);
            existingVariableMaxAmount = existing?.variableMaxAmount ?? null;

            if (dto.containerMenuItems !== undefined) {
                currentContainerMenuItemIds = (
                    await this.containerItemRepo.find({
                        where: { parentMenuItem: { id } },
                        select: { id: true },
                        loadEagerRelations: false,
                    })
                ).map((l) => l.id);
            }
        }

        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            type: dto.type,
            categoryId: dto.categoryId,
            sizeIds: dto.sizeIds,
            containerMenuItems: dto.containerMenuItems,
            variableMaxAmount: dto.variableMaxAmount,
            dynamicProperties: dto.dynamicProperties,
            existingCategoryId,
            existingSizeIds,
            existingVariableMaxAmount,
            currentContainerMenuItemIds,
        };
    }
}
