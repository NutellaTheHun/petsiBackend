import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../../../common/base/named-lookup.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    MenuItemCategory,
    MenuItemCategoryEntity,
} from '../entities/menu-item-category.entity';

/** A named lookup (see `NamedLookupService`). */
@Injectable()
export class MenuItemCategoryService extends NamedLookupService<MenuItemCategoryEntity> {
    constructor(
        @InjectRepository(MenuItemCategory)
        repo: Repository<MenuItemCategory>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'MenuItemCategoryService', requestContextService);
    }
}
