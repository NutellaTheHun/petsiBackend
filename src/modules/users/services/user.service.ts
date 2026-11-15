import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { ChangeDetectorBase } from '../../../common/base/change-detector.base';
import { TenantScopedServiceBase } from '../../../common/base/tenant-scoped-service.base';
import { ValidationException } from '../../../common/validation/validation-exception';
import { hashPassword } from '../../auth/utils/hash';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateUserDto } from '../dto/update-user.dto';
import { User, UserEntity } from '../entities/user.entities';
import { UserChangeDetector } from '../utils/change-detectors/user.change-detector';
import { UserValidator } from '../validators/user.validator';

@Injectable()
export class UserService extends TenantScopedServiceBase<UserEntity> {
    constructor(
        @InjectRepository(User)
        userRepo: Repository<User>,
        requestContextService: RequestContextService,
        private readonly userValidator: UserValidator,
        private readonly userChangeDetector: UserChangeDetector,
    ) {
        super(userRepo, 'UserService', requestContextService, userValidator);
    }

    /**
     * Refuses to delete the last owner. Checked here rather than in
     * `beforeRemove` because `ServiceBase.remove` wraps anything thrown inside
     * its transaction as a database error.
     */
    async remove(id: number): Promise<boolean> {
        const errors = await this.userValidator.validateRemove(id);
        if (errors) {
            throw new ValidationException(errors);
        }
        return super.remove(id);
    }

    /**
     * The caller's tenant's user with exactly this name, or null. Unlike
     * `findAll({ search })` this is an exact match, for callers that need one
     * specific account (the owner bootstrap). The password is stripped.
     */
    async findByName(name: string): Promise<User | null> {
        const user = await this.entityRepo.findOne({
            where: { name, tenantId: this.getTenantId() },
        });
        if (user) {
            (user as { password?: string }).password = undefined;
        }
        return user;
    }

    protected async createEntity(
        dto: CreateUserDto,
        manager: EntityManager,
    ): Promise<User> {
        const password = await hashPassword(dto.password);

        const result = manager.create(User, {
            tenantId: this.getTenantId(),
            name: dto.name,
            email: dto.email,
            isOwner: dto.isOwner ?? false,
            password,
        });
        await manager.save(result);

        return {
            id: result.id,
            tenantId: result.tenantId,
            name: result.name,
            email: result.email,
            isOwner: result.isOwner,
            createdAt: result.createdAt,
            updatedAt: result.updatedAt,
        } as User;
    }

    protected async updateEntity(
        dto: UpdateUserDto,
        manager: EntityManager,
        entity: User,
    ): Promise<void> {
        if (dto.email !== undefined) {
            entity.email = dto.email;
        }

        if (dto.password !== undefined) {
            entity.password = await hashPassword(dto.password);
        }

        if (dto.isOwner !== undefined) {
            entity.isOwner = dto.isOwner;
        }

        if (dto.name !== undefined) {
            entity.name = dto.name;
        }

        await manager.save(entity);
    }

    protected applySearch(
        query: SelectQueryBuilder<User>,
        search: string,
    ): void {
        query.andWhere('(LOWER(entity.name) LIKE :search)', {
            search: `%${search.toLowerCase()}%`,
        });
    }

    protected applySortBy(
        query: SelectQueryBuilder<User>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }

    protected getChangeDetector():
        | ChangeDetectorBase<User, UpdateUserDto>
        | undefined {
        return this.userChangeDetector;
    }
}
