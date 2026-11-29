import { FindOptionsWhere, Repository } from 'typeorm';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { ValidatorHelper } from '../validation/validatator-helper';
import {
    ValidationErrorMap,
    ValidationErrorResponse,
} from '../validation/validation-error';
import { EntityBase } from './entity.base';
import {
    BusinessScopedIdentity,
    ValidatorIdentityBaseInterface,
} from './validator-identity.base.interface';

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
 * Business-rule validation of a create/update request.
 *
 * Two shapes, picked per validator:
 * - **Context shape** (new): override `validateRequest(dto, ctx)`, and
 *   optionally `loadContext` for extra lookups.
 * - **Identity shape** (adapter, removed once every validator has moved):
 *   implement `resolveIdentity` + `validateIdentity`. When both are present
 *   `validate` runs them instead of the context shape, ignoring `stored`.
 */
export abstract class ValidatorBase<
    T extends EntityBase<any, any, any>,
    I extends ValidatorIdentityBaseInterface = ValidatorIdentityBaseInterface,
    C extends ValidatorContext<T['__Entity']> = ValidatorContext<T['__Entity']>,
> {
    protected helper: ValidatorHelper<T['__Entity'], I>;

    constructor(
        private readonly entityRepo: Repository<T['__Entity']>,
        private readonly validationPrefix: string,
        protected readonly requestContextService: RequestContextService,
    ) {
        this.helper = new ValidatorHelper<T['__Entity'], I>();
    }

    public async validateDto(
        dto: T['__CDto'] | T['__UDto'],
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
     * @param id the entity id on update, `'root'` on create
     * @param stored the stored entity on update, already loaded by the caller
     */
    public async validate(
        dto: T['__CDto'] | T['__UDto'],
        id: number | string,
        stored?: T['__Entity'],
    ): Promise<ValidationErrorMap | null> {
        let result: ValidationErrorMap;
        if (this.resolveIdentity && this.validateIdentity) {
            // Identity adapter: the validator resolves its own stored state.
            const identity = await this.resolveIdentity(dto, id);
            result = await this.validateIdentity(identity, id);
        } else {
            const ctx = await this.loadContext(dto, { stored });
            result = await this.validateRequest(dto, ctx);
        }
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
        _dto: T['__CDto'] | T['__UDto'],
        base: ValidatorContext<T['__Entity']>,
    ): Promise<C> {
        return base as C;
    }

    /**
     * The business rules of a context-shape validator. The error map's root
     * id is `ctx.stored?.id ?? 'root'`.
     */
    protected validateRequest(
        _dto: T['__CDto'] | T['__UDto'],
        _ctx: C,
    ): Promise<ValidationErrorMap> {
        throw new Error(
            `${this.validationPrefix} validator implements neither validateRequest nor resolveIdentity/validateIdentity`,
        );
    }

    /** Identity adapter: the rules, checked against a resolved identity. */
    protected validateIdentity?(
        identity: I,
        id?: number | string,
    ): Promise<ValidationErrorMap>;

    /** Identity adapter: turns the DTO plus its id into an identity. */
    public resolveIdentity?(
        dto: T['__CDto'] | T['__UDto'],
        id: number | string,
    ): Promise<I>;

    /**
     * Business fields for a business-partitioned root entity, for
     * `helper.enforceBusinessScope`: the `businessId` the DTO sent (only
     * create DTOs declare it), and on update the stored one.
     */
    protected async resolveBusinessScope(
        dto: object,
        id: number | string,
    ): Promise<BusinessScopedIdentity> {
        const businessId =
            'businessId' in dto && typeof dto.businessId === 'number'
                ? dto.businessId
                : undefined;
        if (typeof id !== 'number') {
            return { businessId, isCreate: true };
        }
        const stored = (await this.entityRepo.findOne({
            where: { id } as unknown as FindOptionsWhere<T['__Entity']>,
            loadEagerRelations: false,
        })) as { businessId?: number } | null;
        return {
            businessId,
            existingBusinessId: stored?.businessId,
            isCreate: false,
        };
    }

    protected getValidateResponse(
        result: ValidationErrorMap,
    ): ValidationErrorResponse | null {
        if (result.isEmpty()) {
            return null;
        }
        return result.buildResponse();
    }
}
