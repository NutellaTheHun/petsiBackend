import { SetMetadata } from '@nestjs/common';

export const LOCATION_SCOPE_KEY = 'locationScope';

export type LocationParamSource = 'params' | 'query' | 'body';

export interface LocationScopeMetadata {
    source: LocationParamSource;
    /** Field name, or a dotted path into a nested object (`params.locationId`). */
    key: string;
    /**
     * When true, a request that carries no target `locationId` isn't denied:
     * `RoleGuard` falls back to the plain `@Roles` check (any location) and
     * the route's service authorizes whatever other scope the request names.
     */
    optional: boolean;
}

export interface LocationScopeOptions {
    optional?: boolean;
}

/**
 * Marks a route as acting on a specific location, so `RoleGuard` checks the
 * required role(s) against that `locationId` specifically instead of "any of
 * the caller's locations" (the default check). `source`/`key` tell the guard
 * where to read the target `locationId` from on the inbound request — a route
 * param, a query param, or a DTO field on the body (a dotted `key` walks into
 * a nested object) — since that varies per route and isn't dictated by this
 * decorator. A missing target is denied unless `optional` is set.
 */
export const LocationScope = (
    source: LocationParamSource,
    key = 'locationId',
    options: LocationScopeOptions = {},
) =>
    SetMetadata<string, LocationScopeMetadata>(LOCATION_SCOPE_KEY, {
        source,
        key,
        optional: options.optional === true,
    });
