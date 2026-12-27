import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../../../common/base/named-lookup.service';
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
    ) {
        super(repo, 'InventoryItemPackageService', requestContextService);
    }
}
