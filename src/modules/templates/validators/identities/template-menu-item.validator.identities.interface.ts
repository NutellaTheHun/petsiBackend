import { ValidatorIdentityBaseInterface } from '../../../../common/base/validator-identity.base.interface';

export interface TemplateMenuItemValidatorIdentity extends ValidatorIdentityBaseInterface {
    readonly menuItemId?: number;
    readonly displayName?: string;
    readonly tablePosIndex?: number;
    readonly parentTemplateId?: number;
    /**
     * The parent template's business, which the menu item must belong to and
     * within which `displayName` is unique. Set by `TemplateValidator` for
     * nested items; otherwise it is read from `parentTemplateId` (create) or
     * the stored item's parent (update).
     */
    readonly businessId?: number;
}
