import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { TemplateMenuItemRowDto } from '../dto/template-menu-item/template-menu-item-row.dto';
import { TemplateDto } from '../dto/template/template.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template, TemplateEntity } from '../entities/template.entity';
import {
    templateMenuItemDisplayNameKey,
    templateMenuItemMenuItemKey,
    templateMenuItemPositionKey,
    validateTemplateMenuItemRow,
} from '../utils/template-menu-item-row';

/**
 * Validates the full `TemplateDto` against the stored template
 * (`ctx.stored`, loaded with its template items by `ServiceBase.update`;
 * none on create).
 *
 * A template belongs to one business, permanently
 * (`helper.enforceBusinessScope`: an echoed `businessId` passes, a changed
 * one is `IMMUTABLE_FIELD`), and its name is unique within that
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
export class TemplateValidator extends ValidatorBase<TemplateEntity> {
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

    protected async validateRequest(
        dto: TemplateDto,
        ctx: ValidatorContext<Template>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceBusinessScope(
            {
                businessId: dto.businessId,
                existingBusinessId: stored?.businessId,
                isCreate: !stored,
            },
            this.businessRepo,
            errorMap,
        );

        // the stored business on update, so a rejected change can't widen
        // the checks below to another business
        const businessId = stored?.businessId ?? dto.businessId;
        if (businessId != null) {
            await this.helper.enforceUnique(
                dto.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId },
            );
        }

        await this.validateTemplateMenuItems(
            dto.templateMenuItems ?? [],
            stored,
            businessId,
            errorMap,
        );

        return errorMap;
    }

    /**
     * @param rows the incoming template item rows, in the order received
     * @param stored the stored template with its items; `undefined` on create
     */
    private async validateTemplateMenuItems(
        rows: TemplateMenuItemRowDto[],
        stored: Template | undefined,
        businessId: number | undefined,
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const currentIds = new Set(
            (stored?.templateMenuItems ?? []).map((t) => t.id),
        );

        // walk the rows in the order received: errors are keyed by index
        for (const [index, row] of rows.entries()) {
            const ownedId =
                row.id != null && currentIds.has(row.id) ? row.id : undefined;
            if (row.id != null && ownedId === undefined) {
                const rowErrors = ValidationErrorMap.forRow(index, row.id);
                rowErrors.addError(
                    stored ? 'INVALID_REFERENCE' : 'INCONSISTENT_STATE',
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
                templateId: stored?.id,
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
}
