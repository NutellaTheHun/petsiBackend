/**
 * A generic diff of two revision snapshots (plain JSON-like objects built by a
 * domain's to-snapshot function from a loaded entity tree):
 * - a scalar (string, number, boolean, null, Date) is compared by value; a key
 *   ending in `Id` is a `reference` change, any other a `scalar` change;
 * - a nested plain object is walked, its paths joined with `.`;
 * - an array of objects with a numeric `id` is matched by id and gives
 *   `added`, `removed` and `updated` (same id, any field different) counts;
 * - an array of ids (numbers or strings) gives `added` and `removed` counts,
 *   ignoring order.
 *
 * Objects inside an array must carry an `id`; a snapshot that puts id-less
 * objects in an array is a bug in its to-snapshot function and throws.
 *
 * The root's optimistic `version` (top-level key `version`) is never compared:
 * every write bumps it, so a bump alone must not make the diff non-empty.
 * To-snapshot functions leave it out too; this is the backstop.
 *
 * An empty result means nothing changed, and the caller writes no revision.
 */
export type SnapshotChange =
    | { op: 'scalar'; path: string; from: unknown; to: unknown }
    | {
          op: 'reference';
          path: string;
          from: number | string | null;
          to: number | string | null;
      }
    | {
          op: 'aggregate';
          path: string;
          added: number;
          removed: number;
          updated: number;
      };

/** Top-level snapshot keys `diffSnapshots` never compares. */
const IGNORED_ROOT_KEYS = new Set(['version']);

export function diffSnapshots(before: object, after: object): SnapshotChange[] {
    const changes: SnapshotChange[] = [];
    diffObjects(
        withoutIgnoredRootKeys(before as Record<string, unknown>),
        withoutIgnoredRootKeys(after as Record<string, unknown>),
        '',
        changes,
    );
    return changes;
}

function withoutIgnoredRootKeys(
    snapshot: Record<string, unknown>,
): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(snapshot).filter(([key]) => !IGNORED_ROOT_KEYS.has(key)),
    );
}

function diffObjects(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    prefix: string,
    out: SnapshotChange[],
): void {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
        const path = prefix ? `${prefix}.${key}` : key;
        const from = before[key];
        const to = after[key];

        if (Array.isArray(from) || Array.isArray(to)) {
            const change = diffArrays(
                Array.isArray(from) ? from : [],
                Array.isArray(to) ? to : [],
                path,
            );
            if (change) out.push(change);
            continue;
        }

        if (isPlainObject(from) && isPlainObject(to)) {
            diffObjects(from, to, path, out);
            continue;
        }

        if (isDeepEqual(from, to)) continue;

        if (key.endsWith('Id') && isIdOrNull(from) && isIdOrNull(to)) {
            out.push({
                op: 'reference',
                path,
                from: from ?? null,
                to: to ?? null,
            });
        } else {
            out.push({
                op: 'scalar',
                path,
                from: serialize(from),
                to: serialize(to),
            });
        }
    }
}

function diffArrays(
    from: unknown[],
    to: unknown[],
    path: string,
): SnapshotChange | undefined {
    const objects = [...from, ...to].some((v) => typeof v === 'object');

    let added = 0;
    let removed = 0;
    let updated = 0;
    if (objects) {
        const fromById = byId(from, path);
        const toById = byId(to, path);
        for (const [id, next] of toById) {
            const prev = fromById.get(id);
            if (prev === undefined) added += 1;
            else if (!isDeepEqual(prev, next)) updated += 1;
        }
        for (const id of fromById.keys()) {
            if (!toById.has(id)) removed += 1;
        }
    } else {
        const fromSet = new Set(from);
        const toSet = new Set(to);
        added = [...toSet].filter((v) => !fromSet.has(v)).length;
        removed = [...fromSet].filter((v) => !toSet.has(v)).length;
    }

    if (added === 0 && removed === 0 && updated === 0) return undefined;
    return { op: 'aggregate', path, added, removed, updated };
}

function byId(items: unknown[], path: string): Map<number, unknown> {
    const map = new Map<number, unknown>();
    for (const item of items) {
        if (!isPlainObject(item) || typeof item.id !== 'number') {
            throw new Error(
                `Snapshot array "${path}" holds an object without a numeric id`,
            );
        }
        map.set(item.id, item);
    }
    return map;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
    return (
        typeof v === 'object' &&
        v !== null &&
        !Array.isArray(v) &&
        !(v instanceof Date)
    );
}

function isIdOrNull(v: unknown): v is number | string | null | undefined {
    return (
        v === null ||
        v === undefined ||
        typeof v === 'number' ||
        typeof v === 'string'
    );
}

function serialize(v: unknown): unknown {
    return v instanceof Date ? v.toISOString() : v;
}

function isDeepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    // `undefined` and `null` both mean "no value" in a snapshot
    if (a == null && b == null) return true;
    if (a instanceof Date || b instanceof Date) {
        return (
            serialize(a) === serialize(b) ||
            (a instanceof Date &&
                b instanceof Date &&
                a.getTime() === b.getTime())
        );
    }
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((v, i) => isDeepEqual(v, b[i]));
    }
    if (isPlainObject(a) && isPlainObject(b)) {
        const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
        for (const key of keys) {
            if (!isDeepEqual(a[key], b[key])) return false;
        }
        return true;
    }
    return false;
}
