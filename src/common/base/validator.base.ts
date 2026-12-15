import { Repository } from 'typeorm';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { ValidatorHelper } from '../validation/validatator-helper';
import {
    ValidationErrorMap,
    ValidationErrorResponse,
} from '../validation/validation-error';
import { EntityBase } from './entity.base';

/**
 * What a validator checks a request against. `ServiceBase.update` loads the
 * stored entity (with its update relations) before validating and passes it
 * in as `stored`; on create there is none. A validator's `loadContext` hook
 * extends this with lookups the stored tree doesn't cover.
 */
export interface ValidatorContext<TStored> {
    /** The stored entity on update; `undefined` on create. */
    readonly stored?: TStored;
}

/**
 * Business-rule validation of a create/update request: the full DTO plus a
 * context holding the stored entity (none on create). A subclass overrides
 * `validateRequest(dto, ctx)`, and optionally `loadContext` for extra
 * lookups (`C` then extends `ValidatorContext`).
 */
export abstract class ValidatorBase<
    T extends EntityBase<any, any>,
    C extends ValidatorContext<T['__Entity']> = ValidatorContext<T['__Entity']>,
> {
    protected helper: ValidatorHelper<T['__Entity']>;

    constructor(
        protected readonly entityRepo: Repository<T['__Entity']>,
        private readonly validationPrefix: string,
        protected readonly requestContextService: RequestContextService,
    ) {
        this.helper = new ValidatorHelper<T['__Entity']>();
    }

    public async validateDto(
        dto: T['__Dto'],
        id: number | string,
        stored?: T['__Entity'],
    ): Promise<ValidationErrorResponse | null> {
        const result = await this.validate(dto, id, stored);
        return result ? this.getValidateResponse(result) : null;
    }

    /**
     * Same as `validateDto`, but returns the error map itself (with log-only context)
     * so `ServiceBase` can hand it to `ValidationException`. Null when there are no errors.
     *
     * @param _id the entity id on update, `'root'` on create (the error map's
     *   root id comes from `stored`)
     * @param stored the stored entity on update, already loaded by the caller
     */
    public async validate(
        dto: T['__Dto'],
        _id: number | string,
        stored?: T['__Entity'],
    ): Promise<ValidationErrorMap | null> {
        const ctx = await this.loadContext(dto, { stored });
        const result = await this.validateRequest(dto, ctx);
        return result.isEmpty() ? null : result;
    }

    /**
     * Optional hook: extend the base context (`stored`) with lookups the
     * stored tree doesn't cover, such as Square link and line ids, in-use
     * counts, or a location's business on create. The default returns the
     * base context unchanged, so a validator that adds nothing needs no
     * override (and `C` stays `ValidatorContext`).
     */
    protected async loadContext(
        _dto: T['__Dto'],
        base: ValidatorContext<T['__Entity']>,
    ): Promise<C> {
        return base as C;
    }

    /**
     * The business rules. The error map's root id is
     * `ctx.stored?.id ?? 'root'`.
     */
    protected abstract validateRequest(
        dto: T['__Dto'],
        ctx: C,
    ): Promise<ValidationErrorMap>;

    protected getValidateResponse(
        result: ValidationErrorMap,
    ): ValidationErrorResponse | null {
        if (result.isEmpty()) {
            return null;
        }
        return result.buildResponse();
    }
}
