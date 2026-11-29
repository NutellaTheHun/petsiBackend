import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../../../common/base/named-lookup.service';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    OrderCategory,
    OrderCategoryEntity,
} from '../entities/order-category.entity';

/** A named lookup (see `NamedLookupService`). */
@Injectable()
export class OrderCategoryService extends NamedLookupService<OrderCategoryEntity> {
    constructor(
        @InjectRepository(OrderCategory)
        repo: Repository<OrderCategory>,
        requestContextService: RequestContextService,
        @InjectRepository(Business)
        businessRepo: Repository<Business>,
    ) {
        super(
            repo,
            'OrderCategoryService',
            requestContextService,
            businessRepo,
        );
    }
}
