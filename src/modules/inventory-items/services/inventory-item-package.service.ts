import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../../../common/base/named-lookup.service';
import { Business } from '../../businesses/entities/business.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    InventoryItemPackage,
    InventoryItemPackageEntity,
} from '../entities/inventory-item-package.entity';

/** A named lookup (see `NamedLookupService`). */
@Injectable()
export class InventoryItemPackageService extends NamedLookupService<InventoryItemPackageEntity> {
    constructor(
        @InjectRepository(InventoryItemPackage)
        repo: Repository<InventoryItemPackage>,
        requestContextService: RequestContextService,
        @InjectRepository(Business)
        businessRepo: Repository<Business>,
    ) {
        super(
            repo,
            'InventoryItemPackageService',
            requestContextService,
            businessRepo,
        );
    }
}
