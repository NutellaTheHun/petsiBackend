import { EntityManager, EntityTarget } from 'typeorm';

export interface SyncSingleChildOptions<
    TParent,
    TKey extends keyof TParent,
    TChild extends { id: number },
    TValue extends object,
> {
    /** The child entity class, used to delete the child by id. */
    childClass: EntityTarget<TChild>;
    /** The parent whose relation receives the synced child. */
    parent: TParent;
    /** The parent's one-to-one relation (declared with `cascade: true`). */
    relation: TKey;
    /** The parent's current child, from the tree the update loaded (`null` on create). */
    current: TChild | null | undefined;
    /** The incoming value: an object creates or updates, `null` deletes, `undefined` leaves it alone. */
    value: TValue | null | undefined;
    /**
     * Builds the child from the value, with its parent reference (and
     * inherited location, if any). Must not save it.
     */
    create: (value: TValue) => TChild | Promise<TChild>;
    /** Applies the full value to the existing child, in place. Must not save it. */
    update: (child: TChild, value: TValue) => void | Promise<void>;
}

/**
 * Syncs a parent's single nullable child (e.g. an order's recurrence
 * schedule) to an incoming value that has no `id`:
 * - `undefined`: unchanged, nothing is touched;
 * - `null`: the current child (if any) is deleted by id right away;
 * - an object: `update` applies it to the current child in place, or
 *   `create` builds one when there is none.
 *
 * The result is assigned to `parent[relation]` and returned. Nothing is
 * saved: the caller's `manager.save(parent)` persists an insert or update
 * through the relation's `cascade: true`. Updating in place is only safe for
 * a child nothing references by id.
 *
 * Parent-level effects of a removal (e.g. clearing the order's occurrence
 * type) belong to the caller.
 */
export async function syncSingleChild<
    TParent,
    TKey extends keyof TParent,
    TChild extends { id: number },
    TValue extends object,
>(
    manager: EntityManager,
    opts: SyncSingleChildOptions<TParent, TKey, TChild, TValue>,
): Promise<TChild | null | undefined> {
    const current = opts.current ?? null;
    if (opts.value === undefined) {
        return current;
    }

    const target = opts.parent as Record<TKey, TChild | null>;
    if (opts.value === null) {
        if (current) {
            await manager.delete(opts.childClass, current.id);
        }
        target[opts.relation] = null;
        return null;
    }

    let child: TChild;
    if (current) {
        await opts.update(current, opts.value);
        child = current;
    } else {
        child = await opts.create(opts.value);
    }
    target[opts.relation] = child;
    return child;
}
