import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareLocationLink } from '../entities/square-location-link.entity';
import { joinAddress } from '../utils/square-order-mapper';
import { SquareConnectionService } from './square-connection.service';

/**
 * Pulls the seller's locations from Square into `SquareLocationLink` rows.
 * Runs without a request context (the OAuth callback is public), so every
 * row is keyed by the connection passed in.
 */
@Injectable()
export class SquareLocationSyncService {
    constructor(
        @InjectRepository(SquareLocationLink)
        private readonly linkRepo: Repository<SquareLocationLink>,
        private readonly connectionService: SquareConnectionService,
    ) {}

    /**
     * Upserts one link per Square location. Existing links get only their
     * Square-side fields refreshed (including `squareAddress`); `enabled`,
     * `pickupHandling` and `deliveryAddressOverride` are never touched. New
     * links start disabled. Locations Square no longer returns keep their
     * links.
     */
    async sync(connection: SquareConnection): Promise<void> {
        const { id: connectionId } = connection;
        const { locations = [] } = await this.connectionService.callSeller(
            connection,
            (api) => api.locations.list(),
        );

        const existing = new Map(
            (await this.linkRepo.find({ where: { connectionId } })).map(
                (link) => [link.squareLocationId, link],
            ),
        );

        for (const squareLocation of locations) {
            if (!squareLocation.id) {
                continue;
            }
            const squareFields = {
                squareName: squareLocation.name ?? '',
                squareStatus: squareLocation.status ?? null,
                timezone: squareLocation.timezone ?? null,
                squareAddress: joinAddress(squareLocation.address),
            };
            const link = existing.get(squareLocation.id);
            if (link) {
                await this.linkRepo.update({ id: link.id }, squareFields);
                continue;
            }

            // A concurrent sync may have inserted it; its row wins.
            await this.linkRepo
                .createQueryBuilder()
                .insert()
                .values({
                    connectionId,
                    squareLocationId: squareLocation.id,
                    ...squareFields,
                    enabled: false,
                })
                .orIgnore()
                .execute();
        }
    }
}
