import { LocationClaim } from '../../auth/utils/jwt-payload';
import { RequestContextService } from '../../request-context/RequestContextService';
import { ROLE_ADMIN, ROLE_MANAGER } from '../../roles/utils/constants';

/**
 * Whether the caller may list and run `management` report definitions: a
 * manager or admin (a role held at any location counts, since runs read all
 * data), or the owner. Everyone else gets `staff` definitions only.
 */
export function canSeeManagementReports(
    requestContextService: RequestContextService,
): boolean {
    if (requestContextService.get<boolean>('isOwner') === true) return true;
    const claims =
        requestContextService.get<LocationClaim[]>('locations') ?? [];
    return claims.some(
        (claim) =>
            claim.roles.includes(ROLE_MANAGER) ||
            claim.roles.includes(ROLE_ADMIN),
    );
}
