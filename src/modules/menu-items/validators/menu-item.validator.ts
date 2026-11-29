import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { DynamicPropertyConfigService } from '../../dynamic-properties/services/dynamic-property-config.service';
import {
    HolderEntityType,
    ValueType,
} from '../../dynamic-properties/entities/dynamic-property-config.entity';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { MenuItemContainerItemRowDto } from '../dto/menu-item-container-item/menu-item-container-item-row.dto';
import { MenuItemDto } from '../dto/menu-item/menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem, MenuItemEntity } from '../entities/menu-item.entity';
import {
    menuItemContainerItemKey,
    validateMenuItemContainerItemRow,
} from '../utils/menu-item-container-item-row';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';

/**
 * Validates the full `MenuItemDto` against the stored menu item
 * (`ctx.stored`, loaded by `ServiceBase.update` with its sizes, container
 * lines and dynamic property values; none on create).
 *
 * A menu item belongs to one business, permanently
 * (`helper.enforceBusinessScope`: an echoed `businessId` passes, a changed
 * one is `IMMUTABLE_FIELD`), and its name is unique within that business.
 * Its category and sizes must be in the same business
 * (`helper.enforceSameBusiness`), and so must each container line's contained
 * item and size.
 *
 * `containerMenuItems` is the full set (see `MenuItemContainerItemRowDto`).
 * Each row is reported at its index: an `id` on create is
 * `INCONSISTENT_STATE`, an `id` that isn't a stored line of this menu item
 * is `INVALID_REFERENCE`, a row's own field errors come from
 * `validateMenuItemContainerItemRow` (checked against the request's
 * `sizeIds` and `variableMaxAmount`), and rows sharing a container size,
 * contained item and contained size are `DUPLICATE_ITEMS` with their
 * `indexes`. Lines on a non-container are `INCONSISTENT_STATE` on `type`.
 *
 * `dynamicProperties` is the full set of values. Each entry is reported at
 * its index. Changing the category while keeping a stored value whose config
 * is scoped to another category is `CONFLICTING_VALUES` on `categoryId` (the
 * value must be left out, or sent as `null`, in the same request).
 */
@Injectable()
export class MenuItemValidator extends ValidatorBase<MenuItemEntity> {
    constructor(
        @InjectRepository(MenuItem)
        private readonly repo: Repository<MenuItem>,

        @InjectRepository(MenuItemSize)
        private readonly menuItemSizeRepo: Repository<MenuItemSize>,

        @InjectRepository(MenuItemCategory)
        private readonly categoryRepo: Repository<MenuItemCategory>,

        private readonly configService: DynamicPropertyConfigService,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'MenuItem', requestContextService);
    }

    protected async validateRequest(
        dto: MenuItemDto,
        ctx: ValidatorContext<MenuItem>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            {
                businessId: dto.businessId,
                existingBusinessId: stored?.businessId,
                isCreate: !stored,
            },
            this.businessRepo,
            errorMap,
        );

        // the stored business on update, so a rejected change can't widen
        // the checks below to another business
        const businessId = stored?.businessId ?? dto.businessId;
        if (businessId != null) {
            await this.helper.enforceUnique(
                dto.name,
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
                    id: dto.categoryId,
                },
                ...(dto.sizeIds ?? []).map((sizeId) => ({
                    field: 'sizes' as const,
                    repo: this.menuItemSizeRepo,
                    id: sizeId,
                })),
            ],
            errorMap,
        );

        if (dto.variableMaxAmount != null) {
            this.helper.enforcePositive(
                dto.variableMaxAmount,
                'variableMaxAmount',
                errorMap,
            );
        }

        await this.validateContainerMenuItems(
            dto,
            dto.containerMenuItems ?? [],
            stored?.containerMenuItems ?? undefined,
            businessId,
            stored?.id,
            errorMap,
        );

        await this.validateDynamicProperties(dto, stored, errorMap);

        return errorMap;
    }

    /**
     * @param rows the incoming lines, in the order received
     * @param current the stored item's lines; `undefined` on create
     */
    private async validateContainerMenuItems(
        dto: MenuItemDto,
        rows: MenuItemContainerItemRowDto[],
        current: MenuItemContainerItem[] | undefined,
        businessId: number | null | undefined,
        menuItemId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        if (rows.length && dto.type !== MENU_ITEM_TYPES.CONTAINER) {
            errorMap.addError('INCONSISTENT_STATE', undefined, ['type']);
        }

        const isCreate = current === undefined;
        const currentIds = new Set((current ?? []).map((l) => l.id));

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const ownedId =
                row.id != null && currentIds.has(row.id) ? row.id : undefined;
            if (row.id != null && ownedId === undefined) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    isCreate ? 'INCONSISTENT_STATE' : 'INVALID_REFERENCE',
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
                parentSizeIds: dto.sizeIds ?? [],
                variableMaxAmount: dto.variableMaxAmount,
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

    private async validateDynamicProperties(
        dto: MenuItemDto,
        stored: MenuItem | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const categoryId = dto.categoryId ?? null;
        const categoryChanged =
            !!stored && (stored.category?.id ?? null) !== categoryId;
        const storedConfigIds = new Set(
            (stored?.dynamicPropertyValues ?? []).map((v) => v.config.id),
        );
        // a stored value the request keeps although its config is scoped to
        // another category than the new one
        let keepsStaleValue = false;

        for (const [index, dp] of (dto.dynamicProperties ?? []).entries()) {
            const childErrorMap = ValidationErrorMap.forRow(index);

            const config = await this.configService.findConfigById(dp.configId);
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

            // `null` stores no value: nothing more to check
            if (dp.value === null) {
                continue;
            }

            if (
                config.holderCategory !== null &&
                config.holderCategory.id !== categoryId
            ) {
                if (categoryChanged && storedConfigIds.has(dp.configId)) {
                    keepsStaleValue = true;
                } else {
                    childErrorMap.addError(
                        'INVALID_REFERENCE',
                        undefined,
                        ['configId'],
                        { value: dp.configId },
                    );
                    errorMap.addChild('dynamicProperties', childErrorMap);
                }
                continue;
            }

            if (config.valueType === ValueType.EntityReference) {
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

                if (
                    config.valueEntityCategory !== null &&
                    valueEntity.category?.id !== config.valueEntityCategory.id
                ) {
                    childErrorMap.addError(
                        'INVALID_REFERENCE',
                        undefined,
                        ['value'],
                        { value: valueEntityId },
                    );
                    errorMap.addChild('dynamicProperties', childErrorMap);
                }
            }
        }

        if (keepsStaleValue) {
            errorMap.addError('CONFLICTING_VALUES', undefined, ['categoryId']);
        }
    }
}
