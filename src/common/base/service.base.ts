import { EntityManager, FindOptionsWhere, Repository } from 'typeorm';
import {
    invalidateFindAllCache,
    invalidateFindOneCache,
} from '../../infrastructure/cache/cache.util';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { DatabaseError } from '../exceptions/database-error';
import { ValidationException } from '../validation/validation-exception';
import { EntityBase } from './entity.base';
import { ReadServiceBase } from './read-service.base';
import { ValidatorIdentityBaseInterface } from './validator-identity.base.interface';
import { ValidatorBase } from './validator.base';

/**
 * The write path (`create`/`update`/`remove` and their lifecycle hooks) on
 * top of `ReadServiceBase`, which owns every read (`findOne`, `findAll`,
 * the scope and cache-scope hooks).
 *
 * Every write invalidates this service's read cache after commit (see
 * `invalidateCache`), whoever the caller is.
 */
export abstract class ServiceBase<
    TEntity extends EntityBase<any, any, any>,
> extends ReadServiceBase<TEntity> {
    constructor(
        entityRepo: Repository<TEntity['__Entity']>,
        servicePrefix: string,
        requestContextService: RequestContextService,
        private readonly validator?: ValidatorBase<
            TEntity,
            ValidatorIdentityBaseInterface
        >,
    ) {
        super(entityRepo, servicePrefix, requestContextService);
    }

    /**
     * @returns The created entity or throws AppHttpException from validation errors.
     */
    public async create(createDto: any): Promise<TEntity['__Entity']> {
        if (this.validator) {
            const validationErrors = await this.validator.validate(
                createDto,
                'root',
            );
            if (validationErrors) {
                throw new ValidationException(validationErrors);
            }
        }

        const created = await this.entityRepo.manager.transaction(
            async (manager) => {
                try {
                    const entity = await this.createEntity(createDto, manager);
                    await this.afterCreateInTransaction(manager, entity);
                    return entity;
                } catch (err) {
                    throw DatabaseError.fromTypeOrmError(err);
                }
            },
        );
        try {
            await this.afterCreateCommitted(created);
        } finally {
            await this.invalidateCache();
        }

        if (created && 'password' in created) {
            (created as { password?: unknown }).password = undefined;
        }

        return created;
    }

    /**
     * Load-first update:
     * 1. load the stored entity with `getUpdateDiffRelations()` through
     *    `findOne`, so not-found and location scoping come before validation
     * 2. validate the request against the stored entity
     * 3. in one transaction: apply (`updateEntity`), save, in-transaction hooks
     * 4. after-commit hook, then cache invalidation
     *
     * @returns Updated entity or throws AppHttpException if validation fails, or NotFoundException if the supplied ID doesn't aquire an entity.
     */
    async update(id: number, updateDto: any): Promise<TEntity['__Entity']> {
        // Not wrapped: findOne already converts DB errors, and its
        // NotFoundException must surface as a 404, not a DatabaseException.
        const toUpdate: TEntity['__Entity'] = await this.findOne(
            id,
            this.getUpdateDiffRelations(),
        );

        if (this.validator) {
            const validationErrors = await this.validator.validate(
                updateDto,
                id,
                toUpdate,
            );
            if (validationErrors) {
                throw new ValidationException(validationErrors);
            }
        }

        // captured before updateEntity mutates the loaded tree
        const before = this.captureBeforeUpdate(toUpdate);
        await this.entityRepo.manager.transaction(async (manager) => {
            await this.updateEntity(
                updateDto as TEntity['__UDto'],
                manager,
                toUpdate,
            );
            try {
                //Save in DB
                await manager.save(toUpdate);
                await this.afterUpdateInTransaction(manager, toUpdate, {
                    before,
                });
            } catch (err) {
                throw DatabaseError.fromTypeOrmError(err);
            }
        });
        try {
            await this.afterUpdateCommitted(toUpdate, { before });
        } finally {
            await this.invalidateCache([id]);
        }
        const resultEntity = await this.entityRepo.findOne({
            where: { id: toUpdate.id as number } as unknown as FindOptionsWhere<
                TEntity['__Entity']
            >,
        });

        if (resultEntity && 'password' in resultEntity) {
            resultEntity.password = undefined;
        }

        return resultEntity;
    }

    async remove(id: number): Promise<boolean> {
        /* const requestId = this.requestContextService.getRequestId();
         try {
             //return (await this.entityRepo.remove( }))).affected !== 0;
             await this.dataSource.transaction(async (manager) => {
                 await manager.remove(await this.entityRepo.findOne({ where: { id } as unknown as FindOptionsWhere<TEntity> }));
             });
             return true;
         } catch (err) {
             throw DatabaseError.fromTypeOrmError(err);
         }*/

        let removed: boolean;
        try {
            removed = await this.entityRepo.manager.transaction(
                async (manager) => {
                    const entity = await manager.findOne(
                        this.entityRepo.target,
                        {
                            where: { id } as unknown as FindOptionsWhere<
                                TEntity['__Entity']
                            >,
                        },
                    );

                    if (!entity) return false;

                    await this.beforeRemove(entity, manager);

                    await manager.remove(entity);

                    await this.afterRemove(entity, manager);

                    return true;
                },
            );
        } catch (err) {
            throw DatabaseError.fromTypeOrmError(err);
        }
        if (removed) {
            await this.invalidateCache([id]);
        }
        return removed;
    }

    /**
     * Drops this service's cached reads: every `findAll` list key (across
     * every location view, via `getCacheInvalidationScope()`) and every
     * cache-scope variant of the `findOne` key for each of `ids`. `create`,
     * `update` and `remove` call it after commit. Any other write to a root
     * or its children (a revert, a cron advance, another module's write)
     * calls it after its own commit, through the owning module's service.
     */
    public async invalidateCache(ids: number[] = []): Promise<void> {
        for (const id of ids) {
            await invalidateFindOneCache(
                this.servicePrefix,
                id,
                this.cacheManager,
            );
        }
        await invalidateFindAllCache(
            this.servicePrefix,
            this.cacheManager,
            this.getCacheInvalidationScope(),
        );
    }

    async insertEntity(
        entity: TEntity['__Entity'],
    ): Promise<TEntity['__Entity'] | null> {
        return await this.entityRepo.save(entity);
    }

    async insertEntities(
        entities: TEntity['__Entity'][],
    ): Promise<TEntity['__Entity'][] | null> {
        const results: TEntity['__Entity'][] = [];
        for (const entity of entities) {
            results.push(await this.entityRepo.save(entity));
        }
        return results;
    }

    protected abstract createEntity(
        dto: TEntity['__CDto'],
        manager: EntityManager,
    ): Promise<TEntity['__Entity']>;

    protected abstract updateEntity(
        dto: TEntity['__UDto'],
        manager: EntityManager,
        entity: TEntity['__Entity'],
    ): Promise<void>;

    /**
     * Optional hook after create entity persisted inside the same transaction.
     */
    protected async afterCreateInTransaction(
        _manager: EntityManager,
        _entity: TEntity['__Entity'],
    ): Promise<void> {
        return;
    }

    /**
     * Optional hook after the create transaction has committed, for side
     * effects that must only happen once the write is durable (e.g. dropping
     * another module's cache).
     */
    protected async afterCreateCommitted(
        _entity: TEntity['__Entity'],
    ): Promise<void> {
        return;
    }

    /**
     * Optional hook: a snapshot of the entity tree `update` loaded (with
     * `getUpdateDiffRelations()`), taken before `updateEntity` mutates it.
     * Passed to the after-update hooks as `ctx.before`, so a revision-tracked
     * service can diff it against an in-transaction reload. Must return a
     * detached value (a plain snapshot), not the entity itself.
     */
    protected captureBeforeUpdate(_entity: TEntity['__Entity']): unknown {
        return undefined;
    }

    /**
     * Optional hook after update entity saved inside the same transaction.
     */
    protected async afterUpdateInTransaction(
        _manager: EntityManager,
        _entity: TEntity['__Entity'],
        _ctx: {
            /** What `captureBeforeUpdate` returned. */
            before?: unknown;
        },
    ): Promise<void> {
        return;
    }

    /**
     * Optional hook after the update transaction has committed, for side
     * effects that need their own transaction. Runs on every update: there is
     * no "nothing changed" short-circuit, so a hook that must only act on a
     * real change compares `ctx.before` with the saved entity itself.
     */
    protected async afterUpdateCommitted(
        _entity: TEntity['__Entity'],
        _ctx: {
            /** What `captureBeforeUpdate` returned. */
            before?: unknown;
        },
    ): Promise<void> {
        return;
    }

    protected getUpdateDiffRelations(): string[] {
        return [];
    }

    protected async beforeRemove(
        _entity: TEntity['__Entity'],
        _manager: EntityManager,
    ): Promise<void> {}

    protected async afterRemove(
        _entity: TEntity['__Entity'],
        _manager: EntityManager,
    ): Promise<void> {}
}
