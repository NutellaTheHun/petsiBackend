import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../common/decorators/PublicLogin';
import { AppRequest } from '../modules/auth/utils/jwt-payload';
import { TestRequestContextService } from './mocks/test-request-context.service';

/** The JWT payload fields the global guards and the scoped services read. */
export interface TestUser {
    roles: string[];
    /** The caller's user id (the JWT `sub`); omit for a caller with no row. */
    userId?: number;
}

/**
 * Stands in for `AuthGuard` in HTTP specs: `@Public()` routes pass untouched;
 * otherwise the spec's current user is attached as `req.user` (what
 * `RoleGuard` reads) and mirrored into the request context (what the services
 * read), the way the real `AuthGuard` does. With no user the request is
 * rejected 401, like a request without a token.
 */
@Injectable()
export class TestUserGuard implements CanActivate {
    constructor(
        private readonly getUser: (() => TestUser | undefined) | undefined,
        private readonly requestContext: TestRequestContextService,
        private readonly reflector: Reflector,
    ) {}

    canActivate(context: ExecutionContext): boolean {
        const isPublic = this.reflector.getAllAndOverride<boolean>(
            IS_PUBLIC_KEY,
            [context.getHandler(), context.getClass()],
        );
        if (isPublic) {
            return true;
        }
        const user = this.getUser?.();
        if (!user) {
            throw new UnauthorizedException();
        }
        context.switchToHttp().getRequest<AppRequest>().user = {
            sub: user.userId,
            roles: user.roles,
        };
        // every key, so a previous request's userId doesn't carry over
        this.requestContext.setContext({
            userId: user.userId,
            roles: user.roles,
        });
        return true;
    }
}
