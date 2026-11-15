import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ChangeDetectorBase } from '../../../common/base/change-detector.base';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateBusinessDto } from '../dto/create-business.dto';
import { UpdateBusinessDto } from '../dto/update-business.dto';
import { Business, BusinessEntity } from '../entities/business.entity';
import { BusinessChangeDetector } from '../utils/change-detectors/business.change-detector';
import { BusinessValidator } from '../validators/business.validator';

@Injectable()
export class BusinessService extends ServiceBase<BusinessEntity> {
    constructor(
        @InjectRepository(Business)
        repo: Repository<Business>,
        requestContextService: RequestContextService,
        validator: BusinessValidator,
        private readonly businessChangeDetector: BusinessChangeDetector,
    ) {
        super(repo, 'BusinessService', requestContextService, validator);
    }

    protected async createEntity(
        dto: CreateBusinessDto,
        manager: EntityManager,
    ): Promise<Business> {
        return await manager.save(manager.create(Business, { name: dto.name }));
    }

    protected async updateEntity(
        dto: UpdateBusinessDto,
        manager: EntityManager,
        entity: Business,
    ): Promise<void> {
        if (dto.name !== undefined) {
            entity.name = dto.name;
        }
        await manager.save(entity);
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

    protected getChangeDetector():
        | ChangeDetectorBase<Business, UpdateBusinessDto>
        | undefined {
        return this.businessChangeDetector;
    }
}
