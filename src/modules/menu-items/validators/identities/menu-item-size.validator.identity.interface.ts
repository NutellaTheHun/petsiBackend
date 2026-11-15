import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from '../../../../common/base/validator-identity.base.interface';

export interface MenuItemSizeValidatorIdentity
    extends ValidatorIdentityBaseInterface, BusinessScopedIdentity {
    readonly name?: string;
}
