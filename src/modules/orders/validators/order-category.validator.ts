import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateOrderCategoryDto } from '../dto/order-category/create-order-category.dto';
import { UpdateOrderCategoryDto } from '../dto/order-category/update-order-category.dto';
import {
    OrderCategory,
    OrderCategoryEntity,
} from '../entities/order-category.entity';
import { OrderCategoryValidatorIdentity } from './identities/order-category.validator.identity.interface';

/**
 * An order category belongs to one business, permanently
 * (`helper.enforceBusinessScope`), and its name is unique within that
 * business.
 */
@Injectable()
export class OrderCategoryValidator extends ValidatorBase<
    OrderCategoryEntity,
    OrderCategoryValidatorIdentity
> {
    constructor(
        @InjectRepository(OrderCategory)
        private readonly repo: Repository<OrderCategory>,

        @InjectRepository(Business)
        private readonly businessRepo: Repository<Business>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'OrderCategory', requestContextService);
    }

    protected async validateIdentity(
        identity: OrderCategoryValidatorIdentity,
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
        dto: CreateOrderCategoryDto | UpdateOrderCategoryDto,
        id: number | string,
    ): Promise<OrderCategoryValidatorIdentity> {
        return {
            ...(await this.resolveBusinessScope(dto, id)),
            name: dto.name,
        };
    }
}
