import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../../common/decorators/PublicRole';
import { AppRequest } from '../../auth/utils/jwt-payload';

@Injectable()
export class RoleGuard implements CanActivate {
    constructor(private reflector: Reflector) {}

    /**
     * No `@Roles` means pass. Otherwise the caller must hold at least one of
     * the required roles in the token's flat `roles` claim. Owners pass.
     */
    canActivate(context: ExecutionContext): boolean {
        const requiredRoles =
            this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
                context.getHandler(),
                context.getClass(),
            ]) ?? [];
        if (requiredRoles.length === 0) {
            return true;
        }

        const { user } = context.switchToHttp().getRequest<AppRequest>();
        if (!user) {
            return false;
        }
        if (user.isOwner === true) {
            return true;
        }

        const held: string[] = Array.isArray(user.roles) ? user.roles : [];
        return requiredRoles.some((role) => held.includes(role));
    }
}
