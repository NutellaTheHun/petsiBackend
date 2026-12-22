import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import { FindAllOptions } from '../../../common/base/read-service.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { ServiceBase } from '../../../common/base/service.base';
import { DtoValidationException } from '../../../common/exceptions/dto-validation-exception';
import { ValidationException } from '../../../common/validation/validation-exception';
import { hashPassword } from '../../auth/utils/hash';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { CreateUserDto } from '../dto/create-user.dto';
import { UserDto } from '../dto/user.dto';
import { User, UserEntity } from '../entities/user.entities';
import { UserValidator } from '../validators/user.validator';

@Injectable()
export class UserService extends ServiceBase<UserEntity> {
    constructor(
        @InjectRepository(User)
        userRepo: Repository<User>,
        requestContextService: RequestContextService,
        private readonly userValidator: UserValidator,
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
     * The user with exactly this name, or null. Unlike
     * `findAll({ search })` this is an exact match, for callers that need one
     * specific account (the owner bootstrap). The password is stripped.
     */
    async findByName(name: string): Promise<User | null> {
        const user = await this.entityRepo.findOne({
            where: { name },
        });
        if (user) {
            (user as { password?: string }).password = undefined;
        }
        return user;
    }

    /**
     * Runs the `CreateUserDto` shape check first, so an internal caller that
     * leaves out the password gets the same 400 `INVALID_REQUEST` as a `POST`
     * (the route's pipe already ran it). On update a missing password means
     * "keep the stored hash", so no such check is needed there.
     */
    async create(dto: CreateUserDto): Promise<User> {
        const errors = await validate(plainToInstance(CreateUserDto, dto));
        if (errors.length > 0) {
            throw DtoValidationException.fromErrors(errors);
        }
        const created = await super.create(dto);
        // reload so the response carries the roles' names, not id stubs
        const reloaded = await this.findOne(created.id);
        (reloaded as { password?: string }).password = undefined;
        return reloaded;
    }

    /**
     * The base's page, with each user's `roles` loaded: the base reads through
     * a query builder, which skips eager relations, and joining the
     * many-to-many there would break the row limit.
     */
    async findAll(options?: FindAllOptions): Promise<PaginatedResult<User>> {
        const page = await super.findAll(options);
        if (page.items.length === 0) {
            return page;
        }
        const withRoles = await this.entityRepo.find({
            where: { id: In(page.items.map((user) => user.id)) },
            relations: { roles: true },
        });
        const rolesById = new Map(withRoles.map((u) => [u.id, u.roles]));
        for (const user of page.items) {
            user.roles = rolesById.get(user.id) ?? [];
        }
        return page;
    }

    protected async createEntity(
        dto: CreateUserDto,
        manager: EntityManager,
    ): Promise<User> {
        return await manager.save(
            manager.create(User, {
                name: dto.name,
                email: dto.email,
                isOwner: dto.isOwner,
                roles: toRoleRefs(dto.roleIds),
                password: await hashPassword(dto.password),
            }),
        );
    }

    /**
     * Applies the full DTO; `version` is the base's. `roleIds` replaces the
     * whole role set. The password is the one exception: absent keeps the
     * stored hash, a value is hashed and saved.
     */
    protected async updateEntity(
        dto: UserDto,
        _manager: EntityManager,
        entity: User,
    ): Promise<void> {
        entity.name = dto.name;
        entity.email = dto.email;
        entity.isOwner = dto.isOwner;
        entity.roles = toRoleRefs(dto.roleIds);
        if (dto.password !== undefined) {
            entity.password = await hashPassword(dto.password);
        }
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
}

function toRoleRefs(roleIds: number[]): Role[] {
    return roleIds.map((id) => ({ id }) as Role);
}
