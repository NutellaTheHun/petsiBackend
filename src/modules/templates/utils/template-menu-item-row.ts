import { EntityManager, Not, Repository } from 'typeorm';
import { ValidatorIdentityBaseInterface } from '../../../common/base/validator-identity.base.interface';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { TemplateMenuItemRowDto } from '../dto/template-menu-item/template-menu-item-row.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';

/**
 * Builds a new template item of `template` from a full row, without saving
 * it. It has no business column (it takes the template's) and is persisted
 * through the template's `templateMenuItems` cascade.
 */
export function buildTemplateMenuItem(
    manager: EntityManager,
    template: Template,
    row: TemplateMenuItemRowDto,
): TemplateMenuItem {
    const item = manager.create(TemplateMenuItem, {
        parentTemplate: { id: template.id },
    });
    applyTemplateMenuItemFields(manager, item, row);
    return item;
}

/** Applies a full row to an existing template item, without saving it. */
export function applyTemplateMenuItemFields(
    manager: EntityManager,
    item: TemplateMenuItem,
    row: TemplateMenuItemRowDto,
): void {
    item.displayName = row.displayName;
    item.tablePosIndex = row.tablePosIndex;
    item.menuItem = manager.create(MenuItem, { id: row.menuItemId });
}

const helper = new ValidatorHelper<
    TemplateMenuItem,
    ValidatorIdentityBaseInterface
>();

export interface ValidateTemplateMenuItemRowArgs {
    /** The parent's array field holding the row (`templateMenuItems`). */
    field: string;
    /** The row's position in the incoming array, as received. */
    index: number;
    row: TemplateMenuItemRowDto;
    /** The current template item the row updates, if any (its id goes in the logged path). */
    current?: { id: number };
    /**
     * The template's business: the menu item must be in it and `displayName`
     * is unique among its template items. With none known only the menu
     * item's existence is checked.
     */
    businessId?: number | null;
    /**
     * The template's own id on update. Its stored rows are replaced by the
     * incoming full set, so they're left out of the `displayName` lookup.
     */
    templateId?: number;
    templateItemRepo: Repository<TemplateMenuItem>;
    menuItemRepo: Repository<MenuItem>;
    /** The parent's error map; failures are added as the row's child entry. */
    errorMap: ValidationErrorMap;
}

/**
 * Validates one template item row's own fields and reports failures on the
 * row's index under `field`:
 * - the menu item is in the template's business (`REFERENCE_NOT_FOUND`, like
 *   a missing one);
 * - `displayName` isn't used by a template item of another template of the
 *   business (`ALREADY_EXISTS`);
 * - `tablePosIndex` is positive (`OUT_OF_RANGE`).
 *
 * Ownership of a row `id` and in-array duplicates are the parent's checks.
 */
export async function validateTemplateMenuItemRow(
    args: ValidateTemplateMenuItemRowArgs,
): Promise<void> {
    const { row } = args;
    const errors = ValidationErrorMap.forRow(args.index, args.current?.id);

    if (args.businessId != null) {
        await helper.enforceSameBusiness(
            args.businessId,
            [
                {
                    field: 'menuItem',
                    repo: args.menuItemRepo,
                    id: row.menuItemId,
                },
            ],
            errors,
        );

        if (row.displayName) {
            await helper.enforceUnique(
                row.displayName,
                args.templateItemRepo,
                'displayName',
                errors,
                undefined,
                {
                    parentTemplate: {
                        businessId: args.businessId,
                        ...(args.templateId !== undefined
                            ? { id: Not(args.templateId) }
                            : {}),
                    },
                },
            );
        }
    } else if (row.menuItemId != null) {
        await helper.enforceExists(
            row.menuItemId,
            args.menuItemRepo,
            'menuItem',
            errors,
        );
    }

    helper.enforcePositive(row.tablePosIndex, 'tablePosIndex', errors);

    if (!errors.isEmpty()) {
        args.errorMap.addChild(args.field, errors);
    }
}

/** Two template item rows collide on the same menu item. */
export function templateMenuItemMenuItemKey(
    row: TemplateMenuItemRowDto,
): number | undefined {
    return row.menuItemId ?? undefined;
}

/** Two template item rows collide on the same row position. */
export function templateMenuItemPositionKey(
    row: TemplateMenuItemRowDto,
): number | undefined {
    return row.tablePosIndex ?? undefined;
}

/** Two template item rows collide on the same display name. */
export function templateMenuItemDisplayNameKey(
    row: TemplateMenuItemRowDto,
): string | undefined {
    return row.displayName || undefined;
}
