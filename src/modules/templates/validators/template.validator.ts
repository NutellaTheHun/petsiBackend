import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateTemplateDto } from '../dto/template/create-template.dto';
import { UpdateTemplateDto } from '../dto/template/update-template.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template, TemplateEntity } from '../entities/template.entity';
import {
    templateMenuItemDisplayNameKey,
    templateMenuItemMenuItemKey,
    templateMenuItemPositionKey,
    validateTemplateMenuItemRow,
} from '../utils/template-menu-item-row';
import { TemplateValidatorIdentity } from './identities/template.validator.identities.interface';

/**
 * A template belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Its template items take the template's business.
 *
 * `templateMenuItems` is the full set (see `TemplateMenuItemRowDto`). Each row
 * is reported at its index: an `id` on create is `INCONSISTENT_STATE`, an `id`
 * that isn't a current item of this template is `INVALID_REFERENCE`, a row's
 * own field errors come from `validateTemplateMenuItemRow`, and rows sharing a
 * menu item, a position or a display name are `DUPLICATE_ITEMS` with their
 * `indexes`.
 */
@Injectable()
export class TemplateValidator extends ValidatorBase<
    TemplateEntity,
    TemplateValidatorIdentity
> {
    constructor(
        @InjectRepository(Template)
        private readonly repo: Repository<Template>,
        @InjectRepository(TemplateMenuItem)
        private readonly templateItemRepo: Repository<TemplateMenuItem>,
        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Template', requestContextService);
    }

    protected async validateIdentity(
        identity: TemplateValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            identity,
            this.businessRepo,
            errorMap,
        );

        const businessId = identity.existingBusinessId ?? identity.businessId;
        if (identity.name && businessId != null) {
            await this.helper.enforceUnique(
                identity.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId },
            );
        }

        if (identity.templateMenuItems !== undefined) {
            await this.validateTemplateMenuItems(
                identity,
                businessId,
                typeof id === 'number' ? id : undefined,
                errorMap,
            );
        }

        return errorMap;
    }

    private async validateTemplateMenuItems(
        identity: TemplateValidatorIdentity,
        businessId: number | null | undefined,
        templateId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const rows = identity.templateMenuItems ?? [];
        const currentIds = new Set(identity.currentTemplateMenuItemIds);

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const ownedId =
                row.id != null && currentIds.has(row.id) ? row.id : undefined;
            if (row.id != null && ownedId === undefined) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    identity.isCreate
                        ? 'INCONSISTENT_STATE'
                        : 'INVALID_REFERENCE',
                    undefined,
                    ['id'],
                    { value: row.id },
                );
                errorMap.addChild('templateMenuItems', rowErrors);
            }

            await validateTemplateMenuItemRow({
                field: 'templateMenuItems',
                index,
                row,
                current: ownedId !== undefined ? { id: ownedId } : undefined,
                businessId,
                templateId,
                templateItemRepo: this.templateItemRepo,
                menuItemRepo: this.menuItemRepo,
                errorMap,
            });
        }

        for (const key of [
            templateMenuItemMenuItemKey,
            templateMenuItemPositionKey,
            templateMenuItemDisplayNameKey,
        ]) {
            this.helper.enforceNoDuplicateRows(
                rows,
                key,
                'templateMenuItems',
                errorMap,
            );
        }
    }

    public async resolveIdentity(
        dto: CreateTemplateDto | UpdateTemplateDto,
        id: number | string,
    ): Promise<TemplateValidatorIdentity> {
        const currentTemplateMenuItemIds =
            typeof id === 'number' && dto.templateMenuItems !== undefined
                ? (
                      await this.templateItemRepo.find({
                          where: { parentTemplate: { id } },
                          select: { id: true },
                          loadEagerRelations: false,
                      })
                  ).map((t) => t.id)
                : [];

        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            templateMenuItems: dto.templateMenuItems,
            currentTemplateMenuItemIds,
        };
    }
}
