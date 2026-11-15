import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateMenuItemCategoryDto } from '../dto/menu-item-category/create-menu-item-category.dto';
import { UpdateMenuItemCategoryDto } from '../dto/menu-item-category/update-menu-item-category.dto';
import {
    MenuItemCategory,
    MenuItemCategoryEntity,
} from '../entities/menu-item-category.entity';
import { MenuItemCategoryValidatorIdentity } from './identities/menu-item-category.validator.identity.interface';

/**
 * A menu item category belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that business.
 */
@Injectable()
export class MenuItemCategoryValidator extends ValidatorBase<
    MenuItemCategoryEntity,
    MenuItemCategoryValidatorIdentity
> {
    constructor(
        @InjectRepository(MenuItemCategory)
        private readonly repo: Repository<MenuItemCategory>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'MenuItemCategory', requestContextService);
    }

    protected async validateIdentity(
        identity: MenuItemCategoryValidatorIdentity,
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

        return errorMap;
    }

    public async resolveIdentity(
        dto: CreateMenuItemCategoryDto | UpdateMenuItemCategoryDto,
        id: number | string,
    ): Promise<MenuItemCategoryValidatorIdentity> {
        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
        };
    }
}
