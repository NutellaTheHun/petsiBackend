import { FindOptionsWhere, In, ObjectLiteral, Repository } from 'typeorm';
import { ArrayKeys, NumericKeys } from '../types';
import { ValidationErrorMap } from './validation-error';

/**
 * The business fields of a business-partitioned root entity, for
 * `ValidatorHelper.enforceBusinessScope`: the `businessId` the DTO sent and,
 * on update, the stored one.
 */
export interface BusinessScope {
    /** The business sent in the DTO. */
    readonly businessId?: number | null;
    /** The stored business, set on update so a change can be rejected. */
    readonly existingBusinessId?: number;
    /** True when validating a create (no stored entity). */
    readonly isCreate: boolean;
}

/** A row with a business column, as `enforceSameBusiness` loads it. */
type BusinessOwnedRow = ObjectLiteral & { id: number; businessId: number };

/**
 * One business-scoped reference for `enforceSameBusiness`: the field the error
 * goes on, the referenced entity's repository, and the referenced id (null or
 * undefined skips it).
 */
export interface SameBusinessReference<TEntity extends ObjectLiteral> {
    readonly field: keyof TEntity;
    readonly repo: Repository<BusinessOwnedRow>;
    readonly id: number | null | undefined;
}

/**
 * Business-rule checks shared by validators. `TEntity` is the entity the
 * error fields name; the values checked come from the DTO (or a row of it).
 */
export class ValidatorHelper<TEntity extends ObjectLiteral> {
    /**
     * Array must not be empty. Returns 'MISSING_PROPERTY' error.
     * @param arrayVal any array
     * @param field array property of entity
     * @param rootErrMap error map to add error to
     */
    public enforceArrayNotEmpty<EntityProp extends ArrayKeys<TEntity>>(
        arrayVal: readonly unknown[] | null | undefined,
        field: EntityProp,
        rootErrMap: ValidationErrorMap,
    ): void {
        if (!arrayVal || (Array.isArray(arrayVal) && arrayVal.length === 0)) {
            rootErrMap.addError('MISSING_PROPERTY', undefined, [String(field)]);
        }
    }

    /**
     * Entity with provided id must exist in the database. Returns 'REFERENCE_NOT_FOUND' error,
     * with the id as log-only context, if not found.
     * @param id id of the entity
     * @param repo repository of the entity
     * @param field property of the entity
     * @param rootErrMap error map to add error to
     */
    public async enforceExists<
        Entity extends ObjectLiteral,
        Prop extends keyof TEntity,
    >(
        id: number,
        repo: Repository<Entity>,
        field: Prop,
        rootErrMap: ValidationErrorMap,
    ): Promise<void> {
        const exists = await repo.findOne({
            where: { id } as unknown as FindOptionsWhere<Entity>,
        });
        if (!exists) {
            rootErrMap.addError(
                'REFERENCE_NOT_FOUND',
                undefined,
                [String(field)],
                { value: id },
            );
        }
    }

    /**
     * The `businessId` of a business-partitioned root entity. On create it is required
     * ('MISSING_PROPERTY') and must exist ('REFERENCE_NOT_FOUND', id as log-only context).
     * On update an echoed value passes and a changed one is 'IMMUTABLE_FIELD'.
     * @param identity the DTO's `businessId`, the stored one on update, and whether it's a create
     * @param businessRepo repository of Business
     * @param rootErrMap error map to add error to
     */
    public async enforceBusinessScope(
        identity: BusinessScope,
        businessRepo: Repository<ObjectLiteral>,
        rootErrMap: ValidationErrorMap,
    ): Promise<void> {
        if (!identity.isCreate) {
            if (
                identity.businessId != null &&
                identity.businessId !== identity.existingBusinessId
            ) {
                rootErrMap.addError('IMMUTABLE_FIELD', undefined, [
                    'businessId',
                ]);
            }
            return;
        }
        if (identity.businessId == null) {
            rootErrMap.addError('MISSING_PROPERTY', undefined, ['businessId']);
            return;
        }
        const exists = await businessRepo.findOne({
            where: { id: identity.businessId },
        });
        if (!exists) {
            rootErrMap.addError(
                'REFERENCE_NOT_FOUND',
                undefined,
                ['businessId'],
                { value: identity.businessId },
            );
        }
    }

    /**
     * Every referenced row must belong to `businessId`. Loads each repository's referenced
     * rows in one query and adds a field-level 'REFERENCE_NOT_FOUND' (the id as log-only
     * context) for each row that is missing or in another business. Another business's row
     * is reported as not found, the same as a missing one. A validator declares all of its
     * business-scoped references in one call.
     *
     * Skipped entirely when `businessId` is null (an unknown business is reported by
     * `enforceBusinessScope`); references with a null id are skipped.
     * @param businessId the business the referencing row belongs to
     * @param refs the references to check
     * @param rootErrMap error map to add errors to
     */
    public async enforceSameBusiness(
        businessId: number | null | undefined,
        refs: SameBusinessReference<TEntity>[],
        rootErrMap: ValidationErrorMap,
    ): Promise<void> {
        if (businessId == null) return;
        const live = refs.filter(
            (ref): ref is SameBusinessReference<TEntity> & { id: number } =>
                ref.id != null,
        );

        const idsByRepo = new Map<Repository<BusinessOwnedRow>, Set<number>>();
        for (const ref of live) {
            const ids = idsByRepo.get(ref.repo) ?? new Set<number>();
            ids.add(ref.id);
            idsByRepo.set(ref.repo, ids);
        }

        const businessByRepo = new Map<
            Repository<BusinessOwnedRow>,
            Map<number, number>
        >();
        for (const [repo, ids] of idsByRepo) {
            const rows = await repo.find({
                where: { id: In([...ids]) },
                select: { id: true, businessId: true },
                loadEagerRelations: false,
            });
            businessByRepo.set(
                repo,
                new Map(rows.map((row) => [row.id, row.businessId])),
            );
        }

        for (const ref of live) {
            if (businessByRepo.get(ref.repo)?.get(ref.id) !== businessId) {
                rootErrMap.addError(
                    'REFERENCE_NOT_FOUND',
                    undefined,
                    [String(ref.field)],
                    { value: ref.id },
                );
            }
        }
    }

    /**
     * Property of the referenced entity must be equal to the target value. Returns 'INVALID_REFERENCE' error if not equal,
     * or 'REFERENCE_NOT_FOUND' if the entity doesn't exist. Both carry the id as log-only context.
     * @param id id of the entity
     * @param field property of the entity
     * @param targetValue target value of the property
     * @param repo repository of the entity
     * @param rootErrMap error map to add error to
     */
    public async enforcePropertyState<
        Entity extends ObjectLiteral,
        Prop extends keyof Entity,
    >(
        id: number,
        field: Prop,
        targetValue: string | number | null | undefined,
        repo: Repository<Entity>,
        rootErrMap: ValidationErrorMap,
    ): Promise<void> {
        if (id == null) return;

        const entity = await repo.findOne({
            where: { id } as unknown as FindOptionsWhere<Entity>,
        });
        if (!entity) {
            rootErrMap.addError(
                'REFERENCE_NOT_FOUND',
                undefined,
                [String(field)],
                { value: id },
            );
            return;
        }

        if (entity[field] !== targetValue) {
            rootErrMap.addError(
                'INVALID_REFERENCE',
                undefined,
                [String(field)],
                { value: id },
            );
        }
    }

    /**
     * Value must be greater than 0. Returns 'OUT_OF_RANGE' error if not greater than 0.
     * Fails if value is less than or equal to 0,
     * VALUE CANNOT EQUAL 0
     * ignores validation if value is null or undefined
     * @param val Value being evaluated
     * @param field corresponding property of entity
     * @param rootErrMap error map to add error to
     */
    public enforcePositive<EntityProp extends keyof TEntity>(
        val: number | null | undefined,
        field: EntityProp,
        rootErrMap: ValidationErrorMap,
    ): void {
        if (val == null) return;

        if (val <= 0) {
            rootErrMap.addError('OUT_OF_RANGE', undefined, [String(field)]);
        }
    }

    /**
     * Value must be equal to or greater than 0. Returns 'OUT_OF_RANGE' error if less than 0.
     * Fails if value is less than 0,
     * VALUE CAN BE 0
     * @param val Value being evaluated
     * @param field corresponding property of entity
     * @param rootErrMap error map to add error to
     */
    public enforceNonNegative<EntityProp extends NumericKeys<TEntity>>(
        val: number | null | undefined,
        field: EntityProp,
        rootErrMap: ValidationErrorMap,
    ): void {
        if (val == null) return;
        if (val < 0) {
            rootErrMap.addError('OUT_OF_RANGE', undefined, [String(field)]);
        }
    }

    /**
     * An update may not change a field. Returns 'IMMUTABLE_FIELD' when both
     * values are present and differ; skipped on create (no existing value)
     * or when the update omits the field.
     * @param existing value currently stored on the entity
     * @param next value the update would set
     * @param field corresponding property of entity
     * @param rootErrMap error map to add error to
     */
    public enforceUnchanged<EntityProp extends keyof TEntity>(
        existing: unknown,
        next: unknown,
        field: EntityProp,
        rootErrMap: ValidationErrorMap,
    ): void {
        if (existing == null || next == null) return;
        if (existing !== next) {
            rootErrMap.addError('IMMUTABLE_FIELD', undefined, [String(field)]);
        }
    }

    /**
     * Value must be found in array. Returns 'INCONSISTENT_STATE' error if not found.
     * @param val value to be found in array
     * @param list array to be searched
     * @param prop property the value represents
     * @param rootErrMap error map to add error to
     */
    public enforceValueInList<
        Entity extends ObjectLiteral,
        Prop extends keyof Entity,
    >(
        val: string | number | null | undefined,
        list: (string | number)[],
        field: Entity[Prop],
        rootErrMap: ValidationErrorMap,
    ): void {
        if (val == null) return;

        if (!list.includes(val)) {
            rootErrMap.addError('INCONSISTENT_STATE', undefined, [
                String(field),
            ]);
        }
    }

    /**
     * Given size ID must be found within the entities list of valid sizes.
     * Returns 'INVALID_REFERENCE' error (size id as log-only context) if not found.
     * Returns 'REFERENCE_NOT_FOUND' on the same field (foreign entity id as log-only context) if the foreign entity doesn't exist.
     *
     * List of sizes to validate from will come from a foreign entity
     *
     * example:
     *
     * validating size of an OrderMenuItem must get list of valid sizes from the MenuItem entity
     *
     * @param sizeId Give Id that must be validated
     * @param foreignEntityId Entity of foreign enttiy containing valid sizes
     * @param foreignRepo repository of entity being validated, can be from a foreign entity
     * @param foreignEntitySizeArrayProp propery of entity contained the list of valid sizes, typically will be from a foreign entity
     * @param field property of entity being validated
     * @param rootErrMap error map to add error to
     * @param id id of the entity being validated
     */
    public async enforceValidSize<
        Entity extends ObjectLiteral,
        Prop extends keyof Entity,
        ForeignEntity extends ObjectLiteral & { id: number },
    >(
        sizeId: number | null | undefined,
        foreignEntityId: number | null | undefined,
        foreignRepo: Repository<ForeignEntity>,
        foreignEntitySizeArrayProp: ArrayKeys<ForeignEntity>,
        field: Prop,
        rootErrMap: ValidationErrorMap,
    ): Promise<void> {
        if (sizeId == null) return;

        const entity = await foreignRepo.findOne({
            where: { id: foreignEntityId } as FindOptionsWhere<ForeignEntity>,
            relations: [foreignEntitySizeArrayProp as string],
        });
        if (!entity) {
            rootErrMap.addError(
                'REFERENCE_NOT_FOUND',
                undefined,
                [String(field)],
                {
                    value: foreignEntityId as number,
                },
            );
            return;
        }

        const sizeArray = entity[foreignEntitySizeArrayProp] as Array<{
            id: number;
        }>;

        if (!sizeArray.some((s) => s.id === sizeId)) {
            rootErrMap.addError(
                'INVALID_REFERENCE',
                undefined,
                [String(field)],
                { value: sizeId },
            );
        }
    }

    /**
     * Entity with provided value for property must not be found in the database. Returns 'ALREADY_EXISTS' error.
     * @param repo repo that is being checked for uniqueness
     * @param field Name of property being checked for uniqueness
     * @param val value being checked against prop for uniqueness
     * @param rootErrMap error map to add error to
     * @param id the row being validated, so it doesn't collide with itself
     * @param scope extra where conditions the uniqueness is scoped to, e.g.
     *   `{ businessId }`, or a relation path for a child row with no business
     *   column of its own (`{ parentTemplate: { businessId } }`)
     */
    public async enforceUnique<
        Entity extends ObjectLiteral,
        Prop extends keyof Entity,
    >(
        val: string | number | null | undefined,
        repo: Repository<Entity>,
        field: Prop,
        rootErrMap: ValidationErrorMap,
        id?: number | string,
        scope?: Partial<Entity> | FindOptionsWhere<Entity>,
    ): Promise<void> {
        if (val == null) return;

        const exists = await repo.find({
            where: { [field]: val, ...scope } as FindOptionsWhere<Entity>,
        });
        if (exists && exists.length > 0) {
            // the row being validated never collides with itself (on create `id` is the string 'root', which matches no row)
            for (const exist of exists) {
                if (exist.id !== id) {
                    rootErrMap.addError('ALREADY_EXISTS', undefined, [
                        String(field),
                    ]);
                    break;
                }
            }
        }
    }

    /**
     * Value must not be found within the provided array. Returns 'CONFLICTING_VALUES' error if found.
     * @param list list of strings being checked against
     * @param prop property being checked for uniqueness
     * @param val value being checked against list for uniqueness
     * @param rootErrMap error map to add error to
     */
    public enforceNotInList<Prop extends keyof TEntity>(
        val: string | number | null | undefined,
        list: (string | number)[],
        field: Prop,
        rootErrMap: ValidationErrorMap,
    ): void {
        if (val == null) return;

        if (list.includes(val)) {
            rootErrMap.addError('CONFLICTING_VALUES', undefined, [
                String(field),
            ]);
        }
    }

    /**
     * Rows of an incoming child array must not collide on `key`. Emits one
     * `DUPLICATE_ITEMS` per colliding key on `field`, with `indexes` set to the
     * colliding rows' positions in the array as received. Rows whose key is
     * null/undefined are skipped.
     */
    public enforceNoDuplicateRows<TRow>(
        rows: TRow[] | null | undefined,
        key: (row: TRow) => string | number | null | undefined,
        field: string,
        rootErrMap: ValidationErrorMap,
    ): void {
        if (!rows || rows.length === 0) return;

        const indexesByKey = new Map<string | number, number[]>();
        rows.forEach((row, index) => {
            const k = key(row);
            if (k == null) return;
            const indexes = indexesByKey.get(k) ?? [];
            indexes.push(index);
            indexesByKey.set(k, indexes);
        });

        for (const indexes of indexesByKey.values()) {
            if (indexes.length > 1) {
                rootErrMap.addIndexesError('DUPLICATE_ITEMS', indexes, [field]);
            }
        }
    }

    /**
     * if the hinge property is set to the given hingeValue, dependents must be populated. Returns 'MISSING_PROPERTY' error if dependents are not populated.
     * @param identity source DTO
     * @param hinge property of Dto whos state determines the required dependents
     * @param hingeValue the state of the hinge property that requires the dependents
     * @param dependents the properties that must be populated if the hinge is set to the hingeValue
     * @param rootErrMap error map to add error to
     */
    public enforceConditionalRequired<
        TDto extends object,
        Prop extends keyof TDto,
        Dep extends readonly (keyof TDto)[],
    >(
        identity: TDto,
        hinge: Prop,
        hingeValue: TDto[Prop],
        dependents: Dep,
        rootErrMap: ValidationErrorMap,
    ): void {
        const currentVal = identity[hinge];

        if (hingeValue === undefined) return;

        if (currentVal === hingeValue) {
            for (const dep of dependents) {
                const val = identity[dep];
                if (val == null || (Array.isArray(val) && val.length === 0)) {
                    // Should probably pass the dependent Props, or both, not just hinge
                    rootErrMap.addError('MISSING_PROPERTY', undefined, [
                        String(dep),
                    ]);
                }
            }
        }
    }

    /**
     * All properties within mutuals array must all be the same state, either undefined/null or populated. Returns 'CONFLICTING_VALUES' error.
     * @param dto source DTO
     * @param mutuals array of properties that are grouped together
     * @param rootErrMap error map to add error to
     */
    public enforceMutualRequired<
        TDto extends object,
        Dep extends readonly (keyof TDto)[],
    >(dto: TDto, mutuals: Dep, rootErrMap: ValidationErrorMap): void {
        if (mutuals.length < 2) return;

        const hasAny = mutuals.some((field) => dto[field] != undefined);
        const hasMissing = mutuals.some((field) => dto[field] == undefined);

        if (hasAny && hasMissing) {
            rootErrMap.addError('CONFLICTING_VALUES', undefined, [
                ...mutuals.map((field) => String(field)),
            ]);
        }
    }

    /**
     * Only one of the two given properties must be populated. Returns 'INCONSISTENT_STATE' error.
     * Cannot both be populated or both be vacant.
     * @param firstProp any prop of dto, must match entity property name (the nested dto)
     * @param secondProp any prop of dto, the (id property)
     * @param rootErrMap error map to add error to
     */
    public enforceOnlyOne<TDto extends object, Prop extends keyof TDto>(
        identity: TDto,
        firstfield: Prop,
        secondfield: Prop,
        rootErrMap: ValidationErrorMap,
    ): void {
        const firstVal = identity[firstfield];
        const secondVal = identity[secondfield];

        if (firstVal && secondVal) {
            rootErrMap.addError('INCONSISTENT_STATE', undefined, [
                String(firstfield),
                String(secondfield),
            ]);
        }
        if (!firstVal && !secondVal) {
            rootErrMap.addError('INCONSISTENT_STATE', undefined, [
                String(firstfield),
                String(secondfield),
            ]);
        }
    }
}
