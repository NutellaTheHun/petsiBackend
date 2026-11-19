import { Request } from 'express';

export interface LocationClaim {
    locationId: number;
    roles: string[];
}

/**
 * Claims `AuthService.signIn` signs into the access token. Every field is
 * optional because tokens issued before a claim existed lack it, so readers
 * check each claim before trusting it.
 */
export interface JwtPayload {
    sub?: number;
    isOwner?: boolean;
    locations?: LocationClaim[];
}

/**
 * An Express request after `AuthGuard` has run (it sets `user` on
 * non-public routes).
 */
export type AppRequest = Request & { user?: JwtPayload };
