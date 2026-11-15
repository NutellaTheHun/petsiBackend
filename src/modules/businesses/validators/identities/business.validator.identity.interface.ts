import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';

export interface BusinessValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly name?: string;
}
