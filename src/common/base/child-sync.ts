import { EntityManager, EntityTarget } from 'typeorm';

/** A child row DTO: no `id` creates a child, an `id` updates that existing child. */
export interface ChildRow {
    readonly id?: number;
}

export interface SyncChildrenOptions<
    TParent,
    TKey extends keyof TParent,
    TChild extends { id: number },
    TRow extends ChildRow,
> {
    /** The child entity class, used to delete the removed children by id. */
    childClass: EntityTarget<TChild>;
    /** The parent whose relation receives the synced children. */
    parent: TParent;
    /** The parent's one-to-many relation (declared with `cascade: true`). */
    relation: TKey;
    /** The parent's current children, from the tree the update loaded (`[]` on create). */
    current: TChild[];
    /** The incoming rows, the full set of children, in the order received. */
    rows: TRow[];
    /**
     * Builds a new child from a row without an `id`, with its parent reference
     * (and inherited location, if any). Must not save it.
     */
    create: (row: TRow) => TChild | Promise<TChild>;
    /** Applies a full row to the existing child it names. Must not save it. */
    update: (child: TChild, row: TRow) => void | Promise<void>;
}

/**
 * Syncs a parent's child collection to a full set of incoming rows:
 * - a row without `id` is built by `create`;
 * - a row with `id` is applied to that current child by `update`;
 * - a current child missing from the rows is deleted, by id, right away.
 *
 * The kept and new children are assigned to `parent[relation]` in incoming
 * order and returned. Nothing is saved: the caller's `manager.save(parent)`
 * persists inserts and updates through the relation's `cascade: true`. The
 * relation's inverse side has `orphanedRowAction: 'disable'`, so the explicit
 * delete here is the only way a child gets deleted. Grandchildren go with it
 * through `ON DELETE CASCADE`.
 *
 * An `id` that isn't among `current` throws: the parent validator must report
 * it (`INVALID_REFERENCE`) before this runs.
 */
export async function syncChildren<
    TParent,
    TKey extends keyof TParent,
    TChild extends { id: number },
    TRow extends ChildRow,
>(
    manager: EntityManager,
    opts: SyncChildrenOptions<TParent, TKey, TChild, TRow>,
): Promise<TChild[]> {
    const currentById = new Map(opts.current.map((c) => [c.id, c]));

    const result: TChild[] = [];
    const keptIds = new Set<number>();
    for (const row of opts.rows) {
        if (row.id === undefined || row.id === null) {
            result.push(await opts.create(row));
            continue;
        }
        const existing = currentById.get(row.id);
        if (!existing) {
            throw new Error(
                `Child id ${row.id} is not a current child of this parent`,
            );
        }
        await opts.update(existing, row);
        keptIds.add(row.id);
        result.push(existing);
    }

    const removedIds = opts.current
        .map((c) => c.id)
        .filter((id) => !keptIds.has(id));
    if (removedIds.length) {
        await manager.delete(opts.childClass, removedIds);
    }

    (opts.parent as Record<TKey, TChild[]>)[opts.relation] = result;
    return result;
}
