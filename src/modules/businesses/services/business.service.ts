import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { BusinessDto } from '../dto/business.dto';
import { Business, BusinessEntity } from '../entities/business.entity';
import { BusinessValidator } from '../validators/business.validator';

@Injectable()
export class BusinessService extends ServiceBase<BusinessEntity> {
    constructor(
        @InjectRepository(Business)
        repo: Repository<Business>,
        requestContextService: RequestContextService,
        validator: BusinessValidator,
    ) {
        super(repo, 'BusinessService', requestContextService, validator);
    }

    protected async createEntity(
        dto: BusinessDto,
        manager: EntityManager,
    ): Promise<Business> {
        return await manager.save(manager.create(Business, { name: dto.name }));
    }

    /** Applies the full DTO; `version` is the base's. */
    protected updateEntity(
        dto: BusinessDto,
        _manager: EntityManager,
        entity: Business,
    ): Promise<void> {
        entity.name = dto.name;
        return Promise.resolve();
    }

    protected applySortBy(
        query: SelectQueryBuilder<Business>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
