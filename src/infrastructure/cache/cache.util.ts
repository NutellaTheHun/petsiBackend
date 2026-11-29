import { Cache } from 'cache-manager';

/**
 * removes all keys for the specific service (and cache scope, e.g. a
 * caller's locations) for findAll requests.
 */
export async function invalidateFindAllCache(
    servicePrefix: string,
    cacheManager: Cache,
    scope = '',
): Promise<void> {
    const trackerKey = `${servicePrefix}-findAll-tracker-${scope}`;
    const keys: string[] = (await cacheManager.get<string[]>(trackerKey)) ?? [];

    for (const key of keys) {
        await cacheManager.del(key);
    }

    await cacheManager.del(trackerKey);

    // DEV-ONLY DELAY TO AVOID RACE CONDITIONS
    if (process.env.NODE_ENV === 'development') {
        await new Promise((resolve) => setTimeout(resolve, 50)); // or 100ms
    }
}

/**
 * Adds the current findAll request key to a set of keys that are currently in
 * the cache to facilitate invalidation per service (and cache scope, e.g.
 * a caller's locations) — see `invalidateFindAllCache`.
 */
export async function trackFindAllKey(
    servicePrefix: string,
    cacheKey: string,
    cacheManager: Cache,
    ttl: number,
    scope = '',
): Promise<void> {
    const trackerKey = `${servicePrefix}-findAll-tracker-${scope}`;

    /*const existingKeys =
    (await cacheManager.get<Set<string>>(trackerKey)) ?? new Set<string>();*/
    const existingKeysArr =
        (await cacheManager.get<string[]>(trackerKey)) ?? [];
    const existingKeys = new Set(existingKeysArr);

    existingKeys.add(cacheKey);

    await cacheManager.set(trackerKey, Array.from(existingKeys), ttl);
}

/**
 * Records a cached `findOne` key under its entity id, so a write can drop
 * every cache-scope variant of that entity (e.g. one per caller location set)
 * without knowing which callers read it — see `invalidateFindOneCache`.
 */
export async function trackFindOneKey(
    servicePrefix: string,
    id: number,
    cacheKey: string,
    cacheManager: Cache,
    ttl: number,
): Promise<void> {
    const trackerKey = `${servicePrefix}-findOne-tracker-${id}`;
    const existingKeys = new Set(
        (await cacheManager.get<string[]>(trackerKey)) ?? [],
    );
    existingKeys.add(cacheKey);
    await cacheManager.set(trackerKey, Array.from(existingKeys), ttl);
}

/** Removes every cached `findOne` entry for one entity id of a service. */
export async function invalidateFindOneCache(
    servicePrefix: string,
    id: number,
    cacheManager: Cache,
): Promise<void> {
    const trackerKey = `${servicePrefix}-findOne-tracker-${id}`;
    const keys: string[] = (await cacheManager.get<string[]>(trackerKey)) ?? [];
    for (const key of keys) {
        await cacheManager.del(key);
    }
    await cacheManager.del(trackerKey);
}
