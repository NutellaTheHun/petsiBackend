import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import {
    NamedLookupEntityBase,
    NamedLookupFields,
    NamedLookupValidator,
} from './named-lookup.validator';
import { ServiceBase } from './service.base';

/**
 * The shared write path of a named lookup table: a global, versioned row
 * with only a `name`, unique across the table (inventory item category,
 * package and vendor; menu item category and size; order category).
 *
 * Builds its own `NamedLookupValidator`. Each entity keeps a thin
 * `@Injectable()` subclass that injects its repository and passes its
 * service name (the cache key prefix).
 */
export abstract class NamedLookupService<
    T extends NamedLookupEntityBase,
> extends ServiceBase<T> {
    constructor(
        repo: Repository<T['__Entity']>,
        servicePrefix: string,
        requestContextService: RequestContextService,
    ) {
        super(
            repo,
            servicePrefix,
            requestContextService,
            new NamedLookupValidator<T>(
                repo,
                servicePrefix,
                requestContextService,
            ),
        );
    }

    protected async createEntity(
        dto: NamedLookupFields,
        manager: EntityManager,
    ): Promise<T['__Entity']> {
        const repo = manager.getRepository<T['__Entity']>(
            this.entityRepo.target,
        );
        return await repo.save(
            repo.create({ name: dto.name } as T['__Entity']),
        );
    }

    /** Applies the full DTO; `version` is the base's. */
    protected updateEntity(
        dto: NamedLookupFields,
        _manager: EntityManager,
        entity: T['__Entity'],
    ): Promise<void> {
        entity.name = dto.name;
        return Promise.resolve();
    }

    protected applySortBy(
        query: SelectQueryBuilder<T['__Entity']>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
    }
}
