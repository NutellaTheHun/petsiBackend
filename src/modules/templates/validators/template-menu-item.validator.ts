import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NestedValidatorBase } from '../../../common/base/nested-validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateTemplateMenuItemDto } from '../dto/template-menu-item/create-template-menu-item.dto';
import { NestedCreateTemplateMenuItemDto } from '../dto/template-menu-item/nested-create-template-menu-item.dto';
import { NestedUpdateTemplateMenuItemDto } from '../dto/template-menu-item/nested-update-template-menu-item.dto';
import { UpdateTemplateMenuItemDto } from '../dto/template-menu-item/update-template-menu-item.dto';
import {
    TemplateMenuItem,
    TemplateMenuItemEntity,
} from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';
import { TemplateMenuItemValidatorIdentity } from './identities/template-menu-item.validator.identities.interface';

/**
 * A template item has no business of its own: its menu item must be in the
 * parent template's business, and its `displayName` is unique within that
 * business. The business is `identity.businessId` from `TemplateValidator`,
 * or read from `parentTemplateId` / the stored item.
 */
@Injectable()
export class TemplateMenuItemValidator extends NestedValidatorBase<
    TemplateMenuItemEntity,
    TemplateMenuItemValidatorIdentity
> {
    constructor(
        @InjectRepository(TemplateMenuItem)
        private readonly repo: Repository<TemplateMenuItem>,
        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,
        @InjectRepository(Template)
        private readonly templateRepo: Repository<Template>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'TemplateMenuItem', requestContextService);
    }

    public async resolveIdentity(
        dto:
            | CreateTemplateMenuItemDto
            | NestedCreateTemplateMenuItemDto
            | UpdateTemplateMenuItemDto
            | NestedUpdateTemplateMenuItemDto,
        _id: number | string,
    ): Promise<TemplateMenuItemValidatorIdentity> {
        return {
            id:
                dto instanceof NestedUpdateTemplateMenuItemDto
                    ? dto.id
                    : undefined,
            createId:
                dto instanceof NestedCreateTemplateMenuItemDto
                    ? dto.createId
                    : undefined,
            displayName: dto.displayName,
            menuItemId: dto.menuItemId,
            tablePosIndex: dto.tablePosIndex,
            parentTemplateId:
                dto instanceof CreateTemplateMenuItemDto
                    ? dto.parentTemplateId
                    : undefined,
        };
    }

    protected async validateIdentity(
        identity: TemplateMenuItemValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        const businessId =
            identity.businessId ??
            (await this.resolveParentBusinessId(identity, id));

        if (identity.displayName && businessId != null) {
            await this.helper.enforceUnique(
                identity.displayName,
                this.repo,
                'displayName',
                errorMap,
                typeof id === 'number' ? id : undefined,
                { parentTemplate: { businessId } },
            );
        }

        // The menu item must be in the parent template's business. With no
        // known business (parent missing), only existence is checked.
        if (businessId != null) {
            await this.helper.enforceSameBusiness(
                businessId,
                [
                    {
                        field: 'menuItem',
                        repo: this.menuItemRepo,
                        id: identity.menuItemId,
                    },
                ],
                errorMap,
            );
        } else if (identity.menuItemId != null) {
            await this.helper.enforceExists(
                identity.menuItemId,
                this.menuItemRepo,
                'menuItem',
                errorMap,
            );
        }

        if (identity.tablePosIndex !== undefined) {
            this.helper.enforcePositive(
                identity.tablePosIndex,
                'tablePosIndex',
                errorMap,
            );
        }

        if (identity.parentTemplateId !== undefined) {
            await this.helper.enforceExists(
                identity.parentTemplateId,
                this.templateRepo,
                'parentTemplate',
                errorMap,
            );
        }

        return errorMap;
    }

    /**
     * The business of the item's parent template, when no parent validator
     * supplied one: from `parentTemplateId` on a standalone create, or from
     * the stored item on a standalone update.
     */
    private async resolveParentBusinessId(
        identity: TemplateMenuItemValidatorIdentity,
        id: number | string,
    ): Promise<number | undefined> {
        if (identity.parentTemplateId !== undefined) {
            const parent = await this.templateRepo.findOne({
                where: { id: identity.parentTemplateId },
                select: { id: true, businessId: true },
                loadEagerRelations: false,
            });
            return parent?.businessId;
        }
        if (typeof id === 'number') {
            const item = await this.repo.findOne({
                where: { id },
                relations: { parentTemplate: true },
                loadEagerRelations: false,
            });
            return item?.parentTemplate?.businessId;
        }
        return undefined;
    }
}
