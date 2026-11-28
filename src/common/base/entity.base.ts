export abstract class EntityBase<TEntity, CDto, UDto> {
    declare __Entity: TEntity;
    declare __CDto: CDto;
    declare __UDto: UDto;
}
