import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { CreateUserDto } from '../dto/create-user.dto';
import { UserDto } from '../dto/user.dto';
import { User, UserEntity } from '../entities/user.entities';

@Injectable()
export class UserValidator extends ValidatorBase<UserEntity> {
    constructor(
        @InjectRepository(User)
        private readonly repo: Repository<User>,
        @InjectRepository(Role)
        private readonly roleRepo: Repository<Role>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'User', requestContextService);
    }

    /**
     * Validates the full DTO against the stored user (`ctx.stored`; none on
     * create): name and email unique across the app, every `roleIds` entry an
     * existing role (`REFERENCE_NOT_FOUND` on `roleIds`), and on update a
     * caller keeps their own `admin`. The password has no business rule.
     */
    protected async validateRequest(
        dto: CreateUserDto | UserDto,
        ctx: ValidatorContext<User>,
    ): Promise<ValidationErrorMap> {
        const id = ctx.stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        if (dto.email) {
            await this.helper.enforceUnique(
                dto.email,
                this.repo,
                'email',
                errorMap,
                id,
            );
        }

        await this.helper.enforceUnique(
            dto.name,
            this.repo,
            'name',
            errorMap,
            id,
        );

        await this.enforceRolesExist(dto.roleIds, errorMap);

        if (ctx.stored) {
            this.enforceKeepOwnAdmin(dto.roleIds, ctx.stored, errorMap);
        }

        return errorMap;
    }

    /** One `REFERENCE_NOT_FOUND` on `roleIds` per unknown role id. */
    private async enforceRolesExist(
        roleIds: number[],
        errorMap: ValidationErrorMap,
    ): Promise<void> {
        const unique = [...new Set(roleIds)];
        if (unique.length === 0) {
            return;
        }
        const found = await this.roleRepo.find({
            where: { id: In(unique) },
            select: { id: true },
        });
        const foundIds = new Set(found.map((role) => role.id));
        for (const id of unique) {
            if (!foundIds.has(id)) {
                errorMap.addError(
                    'REFERENCE_NOT_FOUND',
                    undefined,
                    ['roleIds'],
                    {
                        value: id,
                    },
                );
            }
        }
    }

    /**
     * A caller can't remove `admin` from their own role set. On an update
     * whose target is the caller (`userId` in the request context), where the
     * stored user holds `admin` and `roleIds` doesn't, it's
     * `CONFLICTING_VALUES` on `roleIds`. With the self-delete rule
     * (`validateRemove`) this keeps at least one admin. Writers that don't
     * run as a user (CLI bootstrap, seed) carry no `userId` and are exempt.
     */
    private enforceKeepOwnAdmin(
        roleIds: number[],
        stored: User,
        errorMap: ValidationErrorMap,
    ): void {
        if (!this.isCaller(stored.id)) {
            return;
        }
        const adminRole = (stored.roles ?? []).find(
            (role) => role.name === ROLE_ADMIN,
        );
        if (adminRole && !roleIds.includes(adminRole.id)) {
            errorMap.addError('CONFLICTING_VALUES', undefined, ['roleIds'], {
                value: adminRole.id,
            });
        }
    }

    /**
     * The delete-side counterpart of the keep-your-own-admin rule, called by
     * `UserService.remove` (removal doesn't go through `validate`). Deleting
     * your own account is `CONFLICTING_VALUES` on `id`. Null when the user
     * may be deleted.
     */
    public validateRemove(id: number): ValidationErrorMap | null {
        if (!this.isCaller(id)) {
            return null;
        }
        const errorMap = new ValidationErrorMap(id);
        errorMap.addError('CONFLICTING_VALUES', undefined, ['id'], {
            value: id,
        });
        return errorMap;
    }

    /** Whether `id` is the calling user. False outside a user request. */
    private isCaller(id: number): boolean {
        const userId = this.requestContextService.get<number>('userId');
        return userId !== undefined && userId === id;
    }
}
