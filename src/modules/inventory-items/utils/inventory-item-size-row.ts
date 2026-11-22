import { EntityManager, Repository } from 'typeorm';
import { ValidatorHelper } from '../../../common/validation/validatator-helper';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { AppUnit } from '../../../common/units';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { InventoryItemSize } from '../entities/inventory-item-size.entity';
import { InventoryItem } from '../entities/inventory-item.entity';
import { InventoryItemSizeValidatorIdentity } from '../validators/identities/inventory-item-size.validator.identity.interface';

/**
 * The fields of a size, as sent in a size row (`InventoryItemSizeRowDto`) or a
 * count's inline new size. Shared by every path that creates or updates a size.
 */
export interface InventoryItemSizeFields {
    readonly packageId: number;
    readonly unit: AppUnit;
    readonly measureAmount: number;
    readonly cost: number | null;
}

function costColumn(cost: number | null | undefined): string | null {
    return cost === null || cost === undefined ? null : cost.toString();
}

/**
 * Builds a new size of `item` from its fields, without saving it. The size is
 * persisted through a cascade (the item's `sizes`, or a count item's size).
 */
export function buildInventoryItemSize(
    manager: EntityManager,
    item: InventoryItem | { id: number },
    fields: InventoryItemSizeFields,
): InventoryItemSize {
    return manager.create(InventoryItemSize, {
        inventoryItem: item as InventoryItem,
        package: { id: fields.packageId },
        unit: fields.unit,
        measureAmount: fields.measureAmount,
        cost: costColumn(fields.cost),
    });
}

/** Applies a full set of size fields to an existing size, without saving it. */
export function applyInventoryItemSizeFields(
    manager: EntityManager,
    size: InventoryItemSize,
    fields: InventoryItemSizeFields,
): void {
    size.package = manager.create(InventoryItemPackage, {
        id: fields.packageId,
    });
    size.unit = fields.unit;
    size.measureAmount = fields.measureAmount;
    size.cost = costColumn(fields.cost);
}

const helper = new ValidatorHelper<
    InventoryItemSize,
    InventoryItemSizeValidatorIdentity
>();

export interface ValidateInventoryItemSizeRowArgs {
    /** The parent's array field holding the row (e.g. `sizes`). */
    field: string;
    /** The row's position in the incoming array, as received. */
    index: number;
    row: InventoryItemSizeFields;
    /** The current size the row updates, if any (its id goes in the logged path). */
    current?: { id: number };
    /**
     * The item's business, which the package must be in. With none known only
     * the package's existence is checked.
     */
    businessId?: number | null;
    packageRepo: Repository<InventoryItemPackage>;
    /** The parent's error map; failures are added as the row's child entry. */
    errorMap: ValidationErrorMap;
}

export interface ValidateInventoryItemSizeFieldsArgs {
    row: InventoryItemSizeFields;
    /**
     * The item's business, which the package must be in. With none known only
     * the package's existence is checked.
     */
    businessId?: number | null;
    packageRepo: Repository<InventoryItemPackage>;
    /** The map the failures are added to (a row entry, or a nested size entry). */
    errors: ValidationErrorMap;
}

/**
 * Validates a size's own fields (package, measure amount, cost) into
 * `errors`. Shared by item size rows and a count row's `newItemSize`, so both
 * follow the same rules.
 */
export async function validateInventoryItemSizeFields(
    args: ValidateInventoryItemSizeFieldsArgs,
): Promise<void> {
    const { row, errors } = args;

    if (args.businessId != null) {
        await helper.enforceSameBusiness(
            args.businessId,
            [{ field: 'package', repo: args.packageRepo, id: row.packageId }],
            errors,
        );
    } else {
        await helper.enforceExists(
            row.packageId,
            args.packageRepo,
            'package',
            errors,
        );
    }

    helper.enforcePositive(row.measureAmount, 'measureAmount', errors);
    if (row.cost !== null) {
        helper.enforcePositive(row.cost, 'cost', errors);
    }
}

/**
 * Validates one size row's own fields (`validateInventoryItemSizeFields`), and
 * reports failures on the row's index under `field`. Ownership of a row `id`
 * and in-array duplicates are the parent's checks.
 */
export async function validateInventoryItemSizeRow(
    args: ValidateInventoryItemSizeRowArgs,
): Promise<void> {
    const rowErrors = ValidationErrorMap.forRow(args.index, args.current?.id);
    await validateInventoryItemSizeFields({
        row: args.row,
        businessId: args.businessId,
        packageRepo: args.packageRepo,
        errors: rowErrors,
    });
    if (!rowErrors.isEmpty()) {
        args.errorMap.addChild(args.field, rowErrors);
    }
}

/** The key two size rows collide on: same package, unit and measure amount. */
export function inventoryItemSizeKey(row: InventoryItemSizeFields): string {
    return `${row.packageId}|${row.unit}|${row.measureAmount}`;
}
