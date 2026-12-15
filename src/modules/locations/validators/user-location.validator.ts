import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Role } from '../../roles/entities/role.entity';
import { User } from '../../users/entities/user.entities';
import { UserLocationDto } from '../dto/user-location.dto';
import {
    UserLocation,
    UserLocationEntity,
} from '../entities/user-location.entity';

/**
 * Validates the full `UserLocationDto` against the stored assignment
 * (`ctx.stored`; none on create): the user and every role must exist, and on
 * update an echoed `locationId` passes and a changed one is `IMMUTABLE_FIELD`.
 * The create route's `@LocationScope` checks the caller may target
 * `locationId`; there is no uniqueness rule.
 */
@Injectable()
export class UserLocationValidator extends ValidatorBase<UserLocationEntity> {
    constructor(
        @InjectRepository(UserLocation)
        repo: Repository<UserLocation>,
        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
        @InjectRepository(Role)
        private readonly roleRepo: Repository<Role>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'UserLocation', requestContextService);
    }

    protected async validateRequest(
        dto: UserLocationDto,
        ctx: ValidatorContext<UserLocation>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const errorMap = new ValidationErrorMap(stored?.id ?? 'root');

        if (stored) {
            this.helper.enforceUnchanged(
                stored.locationId,
                dto.locationId,
                'locationId',
                errorMap,
            );
        }

        await this.helper.enforceExists(
            dto.userId,
            this.userRepo,
            'user',
            errorMap,
        );

        for (const roleId of dto.roleIds) {
            await this.helper.enforceExists(
                roleId,
                this.roleRepo,
                'roles',
                errorMap,
            );
        }

        return errorMap;
    }
}
