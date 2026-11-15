import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AppRequest } from '../../modules/auth/utils/jwt-payload';

/**
 * Passes only a caller whose JWT carries `isOwner: true`. `@Roles(admin)`
 * isn't enough for owner-only routes: it also passes an admin of a single
 * location. Applied with `@UseGuards`, so it runs after the global guards.
 */
@Injectable()
export class OwnerGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const { user } = context.switchToHttp().getRequest<AppRequest>();
        return user?.isOwner === true;
    }
}
