export interface ValidatorIdentityBaseInterface {
    id?: number;
    createId?: string;
}

/**
 * Identity fields of a business-partitioned root entity, resolved by
 * `ValidatorBase.resolveBusinessScope` and checked by
 * `ValidatorHelper.enforceBusinessScope`.
 */
export interface BusinessScopedIdentity {
    /** The business sent in the DTO. Only create DTOs declare it. */
    readonly businessId?: number;
    /** The stored business, set on update so a change can be rejected. */
    readonly existingBusinessId?: number;
    /** True when validating a create (no persisted id yet). */
    readonly isCreate: boolean;
}
