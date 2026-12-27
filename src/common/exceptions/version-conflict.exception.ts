import { HttpStatus } from '@nestjs/common';
import { AppHttpException } from './app-http-exception';

export const VERSION_CONFLICT_MESSAGE =
    'This was changed by someone else. Reload it and try again';

/**
 * A versioned update whose `version` no longer matches the stored row:
 * someone else wrote in between. 409 `VERSION_CONFLICT`; the client reloads
 * and reapplies its change, an internal writer reloads and retries.
 *
 * Thrown by `ServiceBase.update`'s compare-and-set (outside the DB-error
 * conversion, so it keeps its status).
 */
export class VersionConflictException extends AppHttpException {
    constructor() {
        super(
            VERSION_CONFLICT_MESSAGE,
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
        );
    }
}
