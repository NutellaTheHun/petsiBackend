import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../../../common/base/named-lookup.service';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    InventoryItemCategory,
    InventoryItemCategoryEntity,
} from '../entities/inventory-item-category.entity';

/** A named lookup (see `NamedLookupService`). */
@Injectable()
export class InventoryItemCategoryService extends NamedLookupService<InventoryItemCategoryEntity> {
    constructor(
        @InjectRepository(InventoryItemCategory)
        repo: Repository<InventoryItemCategory>,
        requestContextService: RequestContextService,
        @InjectRepository(Business)
        businessRepo: Repository<Business>,
    ) {
        super(
            repo,
            'InventoryItemCategoryService',
            requestContextService,
            businessRepo,
        );
    }
}
