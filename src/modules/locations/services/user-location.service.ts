import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { LocationScopedServiceBase } from '../../../common/base/location-scoped-service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { User } from '../../users/entities/user.entities';
import { UserLocationDto } from '../dto/user-location.dto';
import {
    UserLocation,
    UserLocationEntity,
} from '../entities/user-location.entity';
import { UserLocationValidator } from '../validators/user-location.validator';

@Injectable()
export class UserLocationService extends LocationScopedServiceBase<UserLocationEntity> {
    constructor(
        @InjectRepository(UserLocation)
        repo: Repository<UserLocation>,
        requestContextService: RequestContextService,
        validator: UserLocationValidator,
    ) {
        super(repo, 'UserLocationService', requestContextService, validator);
    }

    protected async createEntity(
        dto: UserLocationDto,
        manager: EntityManager,
    ): Promise<UserLocation> {
        const result = manager.create(UserLocation, {
            locationId: dto.locationId,
            user: { id: dto.userId } as User,
            roles: dto.roleIds.map((id) => ({ id }) as Role),
        });
        return await manager.save(result);
    }

    /**
     * Applies the full DTO: the user and the full role set. `locationId`
     * never changes (the validator rejects a different value), and `version`
     * is the base's.
     */
    protected updateEntity(
        dto: UserLocationDto,
        _manager: EntityManager,
        entity: UserLocation,
    ): Promise<void> {
        entity.user = { id: dto.userId } as User;
        entity.roles = dto.roleIds.map((id) => ({ id }) as Role);
        return Promise.resolve();
    }

    protected applyFilters(
        query: SelectQueryBuilder<UserLocation>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.user && filters.user.length > 0) {
            query.andWhere('entity.user IN (:...users)', {
                users: filters.user,
            });
        }
    }

    protected getUpdateDiffRelations(): string[] {
        return ['user', 'roles'];
    }
}
