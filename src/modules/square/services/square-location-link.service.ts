import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import { Repository } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { invalidateFindAllCache } from '../../../infrastructure/cache/cache.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationService } from '../../locations/services/location.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { SquareLocationImportResultDto } from '../dto/square-location-import-result.dto';
import {
    SquareLocationLinkDto,
    SquareLocationLinkPickupRuleResultDto,
} from '../dto/square-location-link.dto';
import { UpdateSquareLocationLinkPickupRuleDto } from '../dto/update-square-location-link-pickup-rule.dto';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import {
    pickupDestinationAddress,
    SquareLocationLinkValidator,
    SquarePickupRule,
} from '../validators/square-location-link.validator';
import { SquareConnectionService } from './square-connection.service';
import { SquareLocationImportService } from './square-location-import.service';

/**
 * The owner's actions on one connection's location links: list, map/unmap,
 * create a Petsi location from a Square one, enable/disable, set the pickup
 * rule. Every method
 * takes the connection id from the route; an unknown connection, or a link
 * of another connection, is a 404. Rows are created only by
 * `SquareLocationSyncService`.
 */
@Injectable()
export class SquareLocationLinkService {
    constructor(
        @InjectRepository(SquareLocationLink)
        private readonly linkRepo: Repository<SquareLocationLink>,
        @InjectRepository(Location)
        private readonly locationRepo: Repository<Location>,
        private readonly locationService: LocationService,
        private readonly importService: SquareLocationImportService,
        private readonly connectionService: SquareConnectionService,
        private readonly linkValidator: SquareLocationLinkValidator,
        private readonly requestContextService: RequestContextService,
        // LocationsModule's cache, so a location created here shows up in
        // `GET /locations` straight away
        @Inject(CACHE_MANAGER) private readonly locationCache: Cache,
    ) {}

    async findAll(connectionId: number): Promise<SquareLocationLinkDto[]> {
        await this.connectionService.getById(connectionId);
        const links = await this.linkRepo.find({
            where: { connectionId },
            order: { squareName: 'ASC', id: 'ASC' },
        });
        return links.map(toDto);
    }

    /**
     * Maps the link to a Petsi location in the connection's business, or
     * unmaps it with `null`. Unmapping also disables it, since only a mapped
     * link can be enabled.
     */
    async setLocation(
        connectionId: number,
        id: number,
        locationId: number | null,
    ): Promise<SquareLocationLinkDto> {
        const connection = await this.connectionService.getById(connectionId);
        const link = await this.findLinkOrThrow(connectionId, id);
        if (locationId != null) {
            const location = await this.locationRepo.findOne({
                where: { id: locationId, businessId: connection.businessId },
            });
            if (!location) {
                const errorMap = new ValidationErrorMap(link.id);
                errorMap.addError(
                    'REFERENCE_NOT_FOUND',
                    undefined,
                    ['locationId'],
                    { value: locationId },
                );
                throw new ValidationException(errorMap);
            }
        }
        await this.linkRepo.update(
            { id: link.id },
            locationId == null
                ? { locationId: null, enabled: false }
                : { locationId },
        );
        return toDto(await this.linkRepo.findOneByOrFail({ id: link.id }));
    }

    /**
     * Creates a Petsi location named after the Square location, through
     * `LocationService` and its validator, in the connection's business, and
     * maps the link to it.
     */
    async createLocation(
        connectionId: number,
        id: number,
    ): Promise<SquareLocationLinkDto> {
        const connection = await this.connectionService.getById(connectionId);
        const link = await this.findLinkOrThrow(connectionId, id);
        const location = await this.locationService.create({
            businessId: connection.businessId,
            name: link.squareName,
        });
        await invalidateFindAllCache(
            this.locationService.servicePrefix,
            this.locationCache,
            this.locationService.getCacheInvalidationScope(),
        );
        await this.linkRepo.update(
            { id: link.id },
            { locationId: location.id },
        );
        return toDto(await this.linkRepo.findOneByOrFail({ id: link.id }));
    }

    /**
     * Enabling requires a mapped Petsi location and a live Square connection,
     * and runs the location's initial order import as the caller. Setting the
     * current value again does nothing. If the import itself fails, the link
     * stays enabled and "Re-sync location" retries it.
     */
    async setEnabled(
        connectionId: number,
        id: number,
        enabled: boolean,
    ): Promise<SquareLocationLinkDto> {
        const link = await this.findLinkOrThrow(connectionId, id);
        if (link.enabled === enabled) {
            return toDto(link);
        }
        if (enabled && link.locationId == null) {
            const errorMap = new ValidationErrorMap(link.id);
            errorMap.addError('MISSING_PROPERTY', undefined, ['locationId']);
            throw new ValidationException(errorMap);
        }
        if (enabled) {
            await this.importService.requireConnection(link.connectionId);
        }
        await this.linkRepo.update({ id: link.id }, { enabled });
        const updated = await this.linkRepo.findOneByOrFail({ id: link.id });
        if (enabled) {
            await this.importService.importLocation(updated, this.getUserId());
        }
        return toDto(updated);
    }

    /**
     * Sets the pickup rule and/or the delivery address override (omitted
     * fields keep their value; a blank override is stored as null). The
     * merged rule goes through `SquareLocationLinkValidator`. When the link is
     * enabled and the rule or the effective destination changes, the result
     * carries `pickup_rule_new_orders_only`: orders already imported keep
     * what they were imported as.
     */
    async setPickupRule(
        connectionId: number,
        id: number,
        dto: UpdateSquareLocationLinkPickupRuleDto,
    ): Promise<SquareLocationLinkPickupRuleResultDto> {
        const link = await this.findLinkOrThrow(connectionId, id);
        const rule: SquarePickupRule = {
            pickupHandling: dto.pickupHandling ?? link.pickupHandling,
            deliveryAddressOverride:
                dto.deliveryAddressOverride === undefined
                    ? link.deliveryAddressOverride
                    : dto.deliveryAddressOverride?.trim() || null,
        };
        const errorMap = this.linkValidator.validatePickupRule(link, rule);
        if (errorMap) {
            throw new ValidationException(errorMap);
        }

        const changesImports =
            rule.pickupHandling !== link.pickupHandling ||
            (rule.pickupHandling === 'deliver_to_spot' &&
                pickupDestinationAddress(link, rule) !==
                    pickupDestinationAddress(link, link));
        await this.linkRepo.update({ id: link.id }, rule);
        const updated = await this.linkRepo.findOneByOrFail({ id: link.id });
        return {
            link: toDto(updated),
            warnings:
                link.enabled && changesImports
                    ? ['pickup_rule_new_orders_only']
                    : [],
        };
    }

    /**
     * Re-runs the initial import for an enabled link as the caller, to
     * recover orders missed while webhooks weren't arriving.
     */
    async resync(
        connectionId: number,
        id: number,
    ): Promise<SquareLocationImportResultDto> {
        const link = await this.findLinkOrThrow(connectionId, id);
        if (!link.enabled) {
            const errorMap = new ValidationErrorMap(link.id);
            errorMap.addError('INCONSISTENT_STATE', undefined, ['enabled']);
            throw new ValidationException(errorMap);
        }
        return this.importService.importLocation(link, this.getUserId());
    }

    /** 404 for an unknown link, or a link of another connection. */
    private async findLinkOrThrow(
        connectionId: number,
        id: number,
    ): Promise<SquareLocationLink> {
        const link = await this.linkRepo.findOne({
            where: { id, connectionId },
        });
        if (!link) {
            throw new NotFoundException();
        }
        return link;
    }

    private getUserId(): number | undefined {
        return this.requestContextService.get<number>('userId');
    }
}

function toDto(link: SquareLocationLink): SquareLocationLinkDto {
    return {
        id: link.id,
        squareLocationId: link.squareLocationId,
        squareName: link.squareName,
        squareStatus: link.squareStatus,
        timezone: link.timezone,
        squareAddress: link.squareAddress,
        pickupHandling: link.pickupHandling,
        deliveryAddressOverride: link.deliveryAddressOverride,
        enabled: link.enabled,
        locationId: link.locationId,
    };
}
