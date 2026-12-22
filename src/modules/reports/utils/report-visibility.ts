import { RequestContextService } from '../../request-context/RequestContextService';
import { ROLE_ADMIN, ROLE_MANAGER } from '../../roles/utils/constants';

/**
 * Whether the caller may list and run `management` report definitions: a
 * manager or admin, or the owner. Everyone else gets `staff` definitions
 * only.
 */
export function canSeeManagementReports(
    requestContextService: RequestContextService,
): boolean {
    if (requestContextService.get<boolean>('isOwner') === true) return true;
    const roles = requestContextService.get<string[]>('roles') ?? [];
    return roles.includes(ROLE_MANAGER) || roles.includes(ROLE_ADMIN);
}
