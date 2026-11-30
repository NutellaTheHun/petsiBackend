import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { LocationDto } from '../dto/location.dto';
import { Location, LocationEntity } from '../entities/location.entity';
import { LocationValidator } from '../validators/location.validator';

@Injectable()
export class LocationService extends ServiceBase<LocationEntity> {
    constructor(
        @InjectRepository(Location)
        repo: Repository<Location>,
        requestContextService: RequestContextService,
        validator: LocationValidator,
    ) {
        super(repo, 'LocationService', requestContextService, validator);
    }

    protected async createEntity(
        dto: LocationDto,
        manager: EntityManager,
    ): Promise<Location> {
        const result = manager.create(Location, {
            businessId: dto.businessId,
            name: dto.name,
            address: dto.address,
            phoneNumber: dto.phoneNumber,
            email: dto.email,
        });
        return await manager.save(result);
    }

    /**
     * Applies the full DTO. `businessId` never changes (the validator
     * rejects a different value), and `version` is the base's.
     */
    protected updateEntity(
        dto: LocationDto,
        _manager: EntityManager,
        entity: Location,
    ): Promise<void> {
        entity.name = dto.name;
        entity.address = dto.address;
        entity.phoneNumber = dto.phoneNumber;
        entity.email = dto.email;
        return Promise.resolve();
    }

    protected applySortBy(
        query: SelectQueryBuilder<Location>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
