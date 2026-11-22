import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SelectQueryBuilder } from 'typeorm';
import { RequestContextService } from '../../modules/request-context/RequestContextService';

/**
 * The location-scoping rules shared by `LocationScopedServiceBase` (write)
 * and `LocationScopedReadServiceBase` (read-only). Both bases delegate to
 * one instance so the rules live in exactly one place. Not for direct use
 * by domain code: extend one of the two bases instead.
 *
 * The owner (`isOwner` request-context value) bypasses every location check.
 */
export class LocationScope {
    constructor(
        private readonly requestContextService: RequestContextService,
    ) {}

    isOwner(): boolean {
        return this.requestContextService.get<boolean>('isOwner') === true;
    }

    getAuthorizedLocationIds(): number[] {
        const locations =
            this.requestContextService.get<
                { locationId: number; roles: string[] }[]
            >('locations') ?? [];
        return locations.map((l) => l.locationId);
    }

    isLocationAuthorized(locationId: number): boolean {
        return (
            this.isOwner() ||
            this.getAuthorizedLocationIds().includes(locationId)
        );
    }

    assertLocationAuthorized(locationId: number): void {
        if (!this.isLocationAuthorized(locationId)) {
            throw new ForbiddenException();
        }
    }

    /** A row at a location the caller isn't assigned to behaves as missing. */
    assertVisible<T>(entity: T): T {
        if (
            !this.isLocationAuthorized(
                (entity as { locationId: number }).locationId,
            )
        ) {
            throw new NotFoundException();
        }
        return entity;
    }

    applyToQuery<T extends object>(
        query: SelectQueryBuilder<T>,
        options?: { locationId?: number },
    ): void {
        if (options?.locationId != null) {
            this.assertLocationAuthorized(options.locationId);
            query.andWhere('entity.locationId = :locationId', {
                locationId: options.locationId,
            });
            return;
        }

        if (!this.isOwner()) {
            const locationIds = this.getAuthorizedLocationIds();
            if (locationIds.length === 0) {
                query.andWhere('1 = 0');
            } else {
                query.andWhere('entity.locationId IN (:...locationIds)', {
                    locationIds,
                });
            }
        }
    }

    /**
     * Results vary by which locations the caller is authorized for, so the
     * cache key folds that in, or two callers with different location
     * assignments could be served each other's cached results.
     */
    cacheScope(baseScope: string): string {
        if (this.isOwner()) {
            return `${baseScope}|owner`;
        }
        const locationIds = [...this.getAuthorizedLocationIds()].sort(
            (a, b) => a - b,
        );
        return `${baseScope}|locations:${locationIds.join(',')}`;
    }
}
