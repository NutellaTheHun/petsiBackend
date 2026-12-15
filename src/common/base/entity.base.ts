/**
 * Type-level pairing of an entity with the one DTO its `POST` and `PUT` take
 * (`never` for an entity with no write route of its own). Services,
 * validators and controllers read the types back as `T['__Entity']` and
 * `T['__Dto']`.
 */
export abstract class EntityBase<TEntity, TDto> {
    declare __Entity: TEntity;
    declare __Dto: TDto;
}
