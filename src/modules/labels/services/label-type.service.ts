import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { LabelTypeDto } from '../dto/label-type/label-type.dto';
import { LabelType, LabelTypeEntity } from '../entities/label-type.entity';
import { LabelTypeValidator } from '../validators/label-type.validator';

@Injectable()
export class LabelTypeService extends ServiceBase<LabelTypeEntity> {
    constructor(
        @InjectRepository(LabelType)
        repo: Repository<LabelType>,
        requestContextService: RequestContextService,
        validator: LabelTypeValidator,
    ) {
        super(repo, 'LabelTypeService', requestContextService, validator);
    }

    protected async createEntity(
        dto: LabelTypeDto,
        manager: EntityManager,
    ): Promise<LabelType> {
        const result = manager.create(LabelType, {
            length: dto.length,
            width: dto.width,
            name: dto.name,
            businessId: dto.businessId,
        });
        return await manager.save(result);
    }

    /**
     * Applies the full DTO. `businessId` never changes (the validator
     * rejects a different value), `version` is the base's, and the base
     * saves the entity afterwards.
     */
    protected updateEntity(
        dto: LabelTypeDto,
        _manager: EntityManager,
        entity: LabelType,
    ): Promise<void> {
        entity.name = dto.name;
        entity.length = dto.length;
        entity.width = dto.width;
        return Promise.resolve();
    }

    protected applySortBy(
        query: SelectQueryBuilder<LabelType>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
