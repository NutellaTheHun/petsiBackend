import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from '../../../../common/base/validator-identity.base.interface';
import { TemplateMenuItemRowDto } from '../../dto/template-menu-item/template-menu-item-row.dto';

export interface TemplateValidatorIdentity
    extends ValidatorIdentityBaseInterface, BusinessScopedIdentity {
    readonly name?: string;
    /** The incoming template item rows, in the order received (undefined: omitted). */
    readonly templateMenuItems?: TemplateMenuItemRowDto[];
    /** Ids of the template's current template items (empty on create or when omitted). */
    readonly currentTemplateMenuItemIds: number[];
}
