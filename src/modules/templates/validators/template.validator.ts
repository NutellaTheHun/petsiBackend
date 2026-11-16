import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { NestedCreateTemplateMenuItemDto } from '../dto/template-menu-item/nested-create-template-menu-item.dto';
import { CreateTemplateDto } from '../dto/template/create-template.dto';
import { UpdateTemplateDto } from '../dto/template/update-template.dto';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template, TemplateEntity } from '../entities/template.entity';
import { TemplateMenuItemValidatorIdentity } from './identities/template-menu-item.validator.identities.interface';
import { TemplateValidatorIdentity } from './identities/template.validator.identities.interface';
import { TemplateMenuItemValidator } from './template-menu-item.validator';

/**
 * A template belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business. Each nested item's menu item must be in the same business
 * (checked by `TemplateMenuItemValidator`, which gets the template's
 * business).
 */
@Injectable()
export class TemplateValidator extends ValidatorBase<
    TemplateEntity,
    TemplateValidatorIdentity
> {
    constructor(
        @InjectRepository(Template)
        private readonly repo: Repository<Template>,
        private readonly templateItemValidator: TemplateMenuItemValidator,
        @InjectRepository(TemplateMenuItem)
        private readonly templateItemRepo: Repository<TemplateMenuItem>,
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

        if (identity.templateMenuItems && identity.templateMenuItems.length) {
            await this.helper.enforceNestedOwnership(
                identity.templateMenuItems,
                id,
                this.templateItemRepo,
                'parentTemplate',
                'templateMenuItems',
                errorMap,
            );

            // enforce no duplicate menuItem
            this.helper.enforceNoDuplicateElements(
                identity.templateMenuItems,
                (tmi) => ({
                    id: tmi.id ?? tmi.createId,
                    identity: `${tmi.menuItemId}`,
                }),
                'templateMenuItems',
                errorMap,
            );

            // enforce no duplicate tablePosIndex
            this.helper.enforceNoDuplicateElements(
                identity.templateMenuItems,
                (tmi) => ({
                    id: tmi.id ?? tmi.createId,
                    identity: `${tmi.tablePosIndex}`,
                }),
                'templateMenuItems',
                errorMap,
            );

            for (const tmi of identity.templateMenuItems) {
                await this.templateItemValidator.validateNestedIdentity(
                    'templateMenuItems',
                    { ...tmi, businessId },
                    errorMap,
                );
            }
        }

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateTemplateDto | UpdateTemplateDto,
        id: number | string,
    ): Promise<TemplateValidatorIdentity> {
        const templateMenuItems: TemplateMenuItemValidatorIdentity[] = [];
        if (dto.templateMenuItems && dto.templateMenuItems.length) {
            for (const tmi of dto.templateMenuItems) {
                const itemId =
                    tmi instanceof NestedCreateTemplateMenuItemDto
                        ? tmi.createId
                        : tmi.id;
                templateMenuItems.push(
                    await this.templateItemValidator.resolveIdentity(
                        tmi,
                        itemId,
                    ),
                );
            }
        }

        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
            templateMenuItems: templateMenuItems,
        };
    }
}
