import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../../../common/base/named-lookup.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    InventoryItemVendor,
    InventoryItemVendorEntity,
} from '../entities/inventory-item-vendor.entity';

/** A named lookup (see `NamedLookupService`). */
@Injectable()
export class InventoryItemVendorService extends NamedLookupService<InventoryItemVendorEntity> {
    constructor(
        @InjectRepository(InventoryItemVendor)
        repo: Repository<InventoryItemVendor>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryItemVendorService', requestContextService);
    }
}
