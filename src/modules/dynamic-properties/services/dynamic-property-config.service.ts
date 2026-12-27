import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { MenuItemDynamicPropertyValue } from '../../menu-items/entities/menu-item-dynamic-property-value.entity';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { RequestContextService } from '../../request-context/RequestContextService';
import { DynamicPropertyConfigDto } from '../dto/dynamic-property-config/dynamic-property-config.dto';
import {
    DynamicPropertyConfig,
    DynamicPropertyConfigEntity,
    deriveFieldRenderType,
} from '../entities/dynamic-property-config.entity';
import { DynamicPropertyConfigValidator } from '../validators/dynamic-property-config.validator';

@Injectable()
export class DynamicPropertyConfigService extends ServiceBase<DynamicPropertyConfigEntity> {
    constructor(
        @InjectRepository(DynamicPropertyConfig)
        repo: Repository<DynamicPropertyConfig>,
        @InjectRepository(MenuItemDynamicPropertyValue)
        private readonly dynPropValueRepo: Repository<MenuItemDynamicPropertyValue>,
        requestContextService: RequestContextService,
        validator: DynamicPropertyConfigValidator,
    ) {
        super(
            repo,
            'DynamicPropertyConfigService',
            requestContextService,
            validator,
        );
    }

    protected async createEntity(
        dto: DynamicPropertyConfigDto,
        manager: EntityManager,
    ): Promise<DynamicPropertyConfig> {
        const holderCategory =
            dto.holderCategoryId != null
                ? await manager.findOne(MenuItemCategory, {
                      where: { id: dto.holderCategoryId },
                  })
                : null;

        const valueEntityCategory =
            dto.valueEntityCategoryId != null
                ? await manager.findOne(MenuItemCategory, {
                      where: { id: dto.valueEntityCategoryId },
                  })
                : null;

        const entity = manager.create(DynamicPropertyConfig, {
            holderEntityType: dto.holderEntityType,
            holderCategory: holderCategory ?? null,
            propertyName: dto.propertyName,
            valueType: dto.valueType,
            valueEntityType: dto.valueEntityType,
            valueEntityCategory: valueEntityCategory ?? null,
        });

        const saved = await manager.save(entity);
        saved.fieldRenderType = deriveFieldRenderType(saved.valueType);
        return saved;
    }

    /** Applies the full DTO; `version` is the base's. */
    protected async updateEntity(
        dto: DynamicPropertyConfigDto,
        manager: EntityManager,
        entity: DynamicPropertyConfig,
    ): Promise<void> {
        entity.holderEntityType = dto.holderEntityType;
        entity.holderCategory =
            dto.holderCategoryId != null
                ? await manager.findOne(MenuItemCategory, {
                      where: { id: dto.holderCategoryId },
                  })
                : null;
        entity.propertyName = dto.propertyName;
        entity.valueType = dto.valueType;
        entity.valueEntityType = dto.valueEntityType;
        entity.valueEntityCategory =
            dto.valueEntityCategoryId != null
                ? await manager.findOne(MenuItemCategory, {
                      where: { id: dto.valueEntityCategoryId },
                  })
                : null;
        entity.fieldRenderType = deriveFieldRenderType(entity.valueType);
    }

    protected applySortBy(
        query: SelectQueryBuilder<DynamicPropertyConfig>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'propertyName') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }

    async findConfigById(id: number): Promise<DynamicPropertyConfig | null> {
        return this.entityRepo.findOne({ where: { id } });
    }

    async hasStaleDynamicPropertyValues(
        menuItemId: number,
        newCategoryId: number | null,
    ): Promise<boolean> {
        const rows = await this.dynPropValueRepo.find({
            where: { menuItem: { id: menuItemId } },
        });
        return rows.some((row) => {
            if (row.config.holderCategory === null) return false;
            return (
                newCategoryId === null ||
                row.config.holderCategory.id !== newCategoryId
            );
        });
    }
}
