import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RoleDto } from '../dto/role.dto';
import { Role, RoleEntity } from '../entities/role.entity';

/**
 * Validates the full `RoleDto` against the stored role
 * (`ctx.stored`; none on create). One rule: the name is unique.
 */
@Injectable()
export class RoleValidator extends ValidatorBase<RoleEntity> {
    constructor(
        @InjectRepository(Role)
        private readonly repo: Repository<Role>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'Role', requestContextService);
    }

    protected async validateRequest(
        dto: RoleDto,
        ctx: ValidatorContext<Role>,
    ): Promise<ValidationErrorMap> {
        const id = ctx.stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        await this.helper.enforceUnique(
            dto.name,
            this.repo,
            'name',
            errorMap,
            id,
        );

        return errorMap;
    }
}
