import { FindOptionsWhere, ObjectLiteral, Repository } from 'typeorm';
import { Business } from '../../modules/businesses/entities/business.entity';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { ValidationErrorMap } from '../validation/validation-error';
import { EntityBase } from './entity.base';
import { ValidatorBase, ValidatorContext } from './validator.base';

/** The stored row of a named lookup table. */
export interface NamedLookupRow extends ObjectLiteral {
    id: number;
    businessId: number;
    name: string;
    version: number;
}

/** The fields of a named lookup's DTO (one class per entity, `POST` and `PUT`). */
export interface NamedLookupFields {
    readonly businessId: number;
    readonly name: string;
    readonly version?: number;
}

/** The `EntityBase` carrier of a named lookup entity. */
export type NamedLookupEntityBase = EntityBase<
    NamedLookupRow,
    NamedLookupFields,
    NamedLookupFields
>;

/**
 * The business rules of every named lookup table: a row belongs to one
 * business, permanently (`helper.enforceBusinessScope`: required on create,
 * an echoed `businessId` passes on update and a changed one is
 * `IMMUTABLE_FIELD`), and its name is unique within that business.
 *
 * Built by `NamedLookupService` from its repository; it isn't a provider.
 */
export class NamedLookupValidator<
    T extends NamedLookupEntityBase,
> extends ValidatorBase<T> {
    constructor(
        private readonly repo: Repository<T['__Entity']>,
        private readonly businessRepo: Repository<Business>,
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

        await this.helper.enforceBusinessScope(
            {
                businessId: dto.businessId,
                existingBusinessId: stored?.businessId,
                isCreate: !stored,
            },
            this.businessRepo,
            errorMap,
        );

        // the stored business on update, so a rejected change can't move the
        // uniqueness check to another business
        const businessId = stored?.businessId ?? dto.businessId;
        if (dto.name && businessId != null) {
            await this.helper.enforceUnique(
                dto.name,
                this.repo,
                'name',
                errorMap,
                id,
                { businessId } as FindOptionsWhere<T['__Entity']>,
            );
        }

        return errorMap;
    }
}
