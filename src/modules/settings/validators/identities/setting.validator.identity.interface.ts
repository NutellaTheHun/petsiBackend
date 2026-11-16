import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';
import { SettingValue } from '../../utils/setting-value.util';

export interface SettingValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly isCreate: boolean;
    readonly name?: string;
    /** null for a global default; on update, the stored row's business. */
    readonly businessId?: number | null;
    readonly value?: SettingValue;
}
