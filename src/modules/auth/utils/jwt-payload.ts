import { Request } from 'express';

/**
 * Claims `AuthService.signIn` signs into the access token. Every field is
 * optional because tokens issued before a claim existed lack it, so readers
 * check each claim before trusting it. `roles` is the user's flat role set
 * (role names).
 */
export interface JwtPayload {
    sub?: number;
    username?: string;
    roles?: string[];
    isOwner?: boolean;
}

/**
 * An Express request after `AuthGuard` has run (it sets `user` on
 * non-public routes).
 */
export type AppRequest = Request & { user?: JwtPayload };
