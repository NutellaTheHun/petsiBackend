import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';

export interface LocationValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly name?: string;
    readonly address?: string;
    readonly phoneNumber?: string;
    readonly email?: string;
    /** The business sent in the DTO. Only the create DTO declares it. */
    readonly businessId?: number;
    /** The stored business, set on update so a change can be rejected. */
    readonly existingBusinessId?: number;
    /** True when validating a create (no persisted id yet). */
    readonly isCreate: boolean;
}
