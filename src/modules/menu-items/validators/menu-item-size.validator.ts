import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateMenuItemSizeDto } from '../dto/menu-item-size/create-menu-item-size.dto';
import { UpdateMenuItemSizeDto } from '../dto/menu-item-size/update-menu-item-size.dto';
import {
    MenuItemSize,
    MenuItemSizeEntity,
} from '../entities/menu-item-size.entity';
import { MenuItemSizeValidatorIdentity } from './identities/menu-item-size.validator.identity.interface';

/**
 * A menu item size belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that business.
 */
@Injectable()
export class MenuItemSizeValidator extends ValidatorBase<
    MenuItemSizeEntity,
    MenuItemSizeValidatorIdentity
> {
    constructor(
        @InjectRepository(MenuItemSize)
        private readonly repo: Repository<MenuItemSize>,
        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'MenuItemSize', requestContextService);
    }

    protected async validateIdentity(
        identity: MenuItemSizeValidatorIdentity,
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
        dto: CreateMenuItemSizeDto | UpdateMenuItemSizeDto,
        id: number | string,
    ): Promise<MenuItemSizeValidatorIdentity> {
        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
        };
    }
}
