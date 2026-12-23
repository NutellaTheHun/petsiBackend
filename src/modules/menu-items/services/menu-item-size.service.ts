import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../../../common/base/named-lookup.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    MenuItemSize,
    MenuItemSizeEntity,
} from '../entities/menu-item-size.entity';

/** A named lookup (see `NamedLookupService`). */
@Injectable()
export class MenuItemSizeService extends NamedLookupService<MenuItemSizeEntity> {
    constructor(
        @InjectRepository(MenuItemSize)
        repo: Repository<MenuItemSize>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'MenuItemSizeService', requestContextService);
    }
}
