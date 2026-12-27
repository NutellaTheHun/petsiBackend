import { ObjectLiteral, Repository } from 'typeorm';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { ValidationErrorMap } from '../validation/validation-error';
import { EntityBase } from './entity.base';
import { ValidatorBase, ValidatorContext } from './validator.base';

/** The stored row of a named lookup table. */
export interface NamedLookupRow extends ObjectLiteral {
    id: number;
    name: string;
    version: number;
}

/** The fields of a named lookup's DTO (one class per entity, `POST` and `PUT`). */
export interface NamedLookupFields {
    readonly name: string;
    readonly version?: number;
}

/** The `EntityBase` carrier of a named lookup entity. */
export type NamedLookupEntityBase = EntityBase<
    NamedLookupRow,
    NamedLookupFields
>;

/**
 * The business rule of every named lookup table: its name is unique across
 * the whole table (`ALREADY_EXISTS` on `name`).
 *
 * Built by `NamedLookupService` from its repository; it isn't a provider.
 */
export class NamedLookupValidator<
    T extends NamedLookupEntityBase,
> extends ValidatorBase<T> {
    constructor(
        private readonly repo: Repository<T['__Entity']>,
        validationPrefix: string,
        requestContextService: RequestContextService,
    ) {
        super(repo, validationPrefix, requestContextService);
    }

    protected async validateRequest(
        dto: NamedLookupFields,
        ctx: ValidatorContext<T['__Entity']>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        if (dto.name) {
            await this.helper.enforceUnique(
                dto.name,
                this.repo,
                'name',
                errorMap,
                id,
            );
        }

        return errorMap;
    }
}
