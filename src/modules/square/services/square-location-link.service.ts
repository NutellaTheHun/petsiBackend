import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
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
 * An admin's actions on one connection's location links: list,
 * enable/disable, set the pickup rule, re-sync. Every method takes the
 * connection id from the route; an unknown connection, or a link of another
 * connection, is a 404. Rows are created only by `SquareLocationSyncService`.
 */
@Injectable()
export class SquareLocationLinkService {
    constructor(
        @InjectRepository(SquareLocationLink)
        private readonly linkRepo: Repository<SquareLocationLink>,
        private readonly importService: SquareLocationImportService,
        private readonly connectionService: SquareConnectionService,
        private readonly linkValidator: SquareLocationLinkValidator,
        private readonly requestContextService: RequestContextService,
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
     * Enabling requires a live Square connection, and runs the location's
     * initial order import as the caller. Setting the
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
    };
}
