import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Column } from 'typeorm';

/** Property name of the version column `ServiceBase` manages. */
export const VERSION_PROPERTY = 'version';

/** A root entity that opted into optimistic versioning. */
export interface Versioned {
    version: number;
}

/**
 * The optimistic-version column of a root entity with a PUT route: a plain
 * integer, 1 on create (existing rows default to 1). Declaring it opts the
 * entity into `ServiceBase`'s compare-and-set on update and makes
 * `bumpVersion`/`incrementVersion` available for its service.
 *
 * Managed by the service, not TypeORM's `@VersionColumn` (that one doesn't
 * increment when only children change). Child tables never get one.
 *
 * ```ts
 * @EntityVersionColumn()
 * version: number;
 * ```
 */
export function EntityVersionColumn(): PropertyDecorator {
    return applyDecorators(
        ApiProperty({
            example: 1,
            description:
                'Optimistic version: send the value last read on PUT; a stale value is a 409 VERSION_CONFLICT',
        }),
        Column({ type: 'integer', default: 1 }),
    );
}
