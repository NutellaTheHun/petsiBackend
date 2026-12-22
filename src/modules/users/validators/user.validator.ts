import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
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
     * existing role (`REFERENCE_NOT_FOUND` on `roleIds`), and the owner-flag
     * rules. The password has no business rule.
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

        await this.enforceOwnerFlagRules(
            dto.isOwner,
            ctx.stored?.isOwner ?? false,
            errorMap,
            id,
        );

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
     * Only an owner may change the owner flag. A value equal to `current`
     * (`false` on create, the stored value on update) is accepted from
     * anyone, so a full PUT can echo the field back. A real change by a
     * non-owner is `IMMUTABLE_FIELD`: the UI never offers the toggle to
     * anyone else. Clearing the flag on the last owner in the app is
     * `CONFLICTING_VALUES`, which the owner resolves by promoting someone else
     * first. This is a validator check only, not a DB constraint.
     */
    private async enforceOwnerFlagRules(
        isOwner: boolean,
        current: boolean,
        errorMap: ValidationErrorMap,
        id: number | string,
    ): Promise<void> {
        if (isOwner === current) {
            return;
        }

        if (this.requestContextService.get<boolean>('isOwner') !== true) {
            errorMap.addError('IMMUTABLE_FIELD', undefined, ['isOwner']);
            return;
        }

        if (!isOwner && (await this.isLastOwner(id as number))) {
            errorMap.addError('CONFLICTING_VALUES', undefined, ['isOwner'], {
                value: id,
            });
        }
    }

    /**
     * The delete-side counterpart of the last-owner rule, called by
     * `UserService.remove` (removal doesn't go through `validate`). Null when
     * the user may be deleted.
     */
    public async validateRemove(
        id: number,
    ): Promise<ValidationErrorMap | null> {
        if (!(await this.isStoredOwner(id)) || !(await this.isLastOwner(id))) {
            return null;
        }
        const errorMap = new ValidationErrorMap(id);
        errorMap.addError('CONFLICTING_VALUES', undefined, ['isOwner'], {
            value: id,
        });
        return errorMap;
    }

    private async isStoredOwner(id: number): Promise<boolean> {
        const target = await this.repo.findOne({
            where: { id },
            select: { id: true, isOwner: true },
        });
        return target?.isOwner === true;
    }

    /** Whether no owner other than `id` exists anywhere in the app. */
    private async isLastOwner(id: number): Promise<boolean> {
        const otherOwners = await this.repo.count({
            where: { isOwner: true, id: Not(id) },
        });
        return otherOwners === 0;
    }
}
