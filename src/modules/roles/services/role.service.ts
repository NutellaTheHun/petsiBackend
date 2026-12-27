import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ServiceBase } from '../../../common/base/service.base';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RoleDto } from '../dto/role.dto';
import { Role, RoleEntity } from '../entities/role.entity';
import { RoleValidator } from '../validators/role.validator';

@Injectable()
export class RoleService extends ServiceBase<RoleEntity> {
    constructor(
        @InjectRepository(Role)
        repo: Repository<Role>,
        requestContextService: RequestContextService,
        validator: RoleValidator,
    ) {
        super(repo, 'RoleService', requestContextService, validator);
    }

    protected async createEntity(
        dto: RoleDto,
        manager: EntityManager,
    ): Promise<Role> {
        const result = manager.create(Role, {
            name: dto.name,
        });
        return await manager.save(result);
    }

    /** Applies the full DTO; `version` is the base's. */
    protected updateEntity(
        dto: RoleDto,
        _manager: EntityManager,
        entity: Role,
    ): Promise<void> {
        entity.name = dto.name;
        return Promise.resolve();
    }

    protected applySortBy(
        query: SelectQueryBuilder<Role>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
