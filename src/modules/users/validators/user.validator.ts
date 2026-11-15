import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { ValidatorBase } from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateUserDto } from '../dto/update-user.dto';
import { User, UserEntity } from '../entities/user.entities';
import { UserValidatorIdentity } from './identities/user.valdiator.identity.interface';

@Injectable()
export class UserValidator extends ValidatorBase<
    UserEntity,
    UserValidatorIdentity
> {
    constructor(
        @InjectRepository(User)
        private readonly repo: Repository<User>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'User', requestContextService);
    }
    protected async validateIdentity(
        identity: UserValidatorIdentity,
        id: number | string,
    ): Promise<ValidationErrorMap> {
        const errorMap = new ValidationErrorMap(id);

        if (identity.email) {
            await this.helper.enforceUnique(
                identity.email,
                this.repo,
                'email',
                errorMap,
                id,
            );
        }

        if (identity.password) {
            // password requirements?
        }

        if (identity.name) {
            await this.helper.enforceUnique(
                identity.name,
                this.repo,
                'name',
                errorMap,
                id,
                {
                    tenantId:
                        this.requestContextService.get<number>('tenantId'),
                },
            );
        }

        if (identity.isOwner !== undefined) {
            await this.enforceOwnerFlagRules(identity.isOwner, errorMap, id);
        }

        return errorMap;
    }

    /**
     * Only an owner may change the owner flag. A value equal to the current
     * one (`false` on create, the stored value on update) is accepted from
     * anyone, so forms can echo the field back. A real change by a non-owner
     * is `IMMUTABLE_FIELD`: the UI never offers the toggle to anyone else.
     * Clearing the flag on the last owner of the tenant is
     * `CONFLICTING_VALUES`, which the owner resolves by promoting someone else
     * first. This is a validator check only, not a DB constraint.
     */
    private async enforceOwnerFlagRules(
        isOwner: boolean,
        errorMap: ValidationErrorMap,
        id: number | string,
    ): Promise<void> {
        const current =
            typeof id === 'number' ? await this.isStoredOwner(id) : false;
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
            where: { id, tenantId: this.getTenantId() },
            select: { id: true, isOwner: true },
        });
        return target?.isOwner === true;
    }

    /** Whether no owner other than `id` exists in the tenant. */
    private async isLastOwner(id: number): Promise<boolean> {
        const otherOwners = await this.repo.count({
            where: { tenantId: this.getTenantId(), isOwner: true, id: Not(id) },
        });
        return otherOwners === 0;
    }

    private getTenantId(): number | undefined {
        return this.requestContextService.get<number>('tenantId');
    }

    public async resolveIdentity(
        dto: CreateUserDto | UpdateUserDto,
        _id: number | string,
    ): Promise<UserValidatorIdentity> {
        return {
            email: dto.email,
            password: dto.password,
            name: dto.name,
            isOwner: dto.isOwner,
        } as UserValidatorIdentity;
    }
}
