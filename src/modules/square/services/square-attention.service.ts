import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { RequestContextService } from '../../request-context/RequestContextService';
import {
    SquareAttentionDto,
    SquareConnectionAttentionDto,
    SquareLocationAttentionDto,
} from '../dto/square-attention.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareUnresolvedLine } from '../entities/square-unresolved-line.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';

/**
 * The attention queue as data (there are no notifications): per-location
 * pending lines and open issues, limited to the locations whose orders the
 * caller can read (all of them for an owner), plus per-connection counts of
 * unmapped and unreviewed links (anyone) and of open issues with no Petsi
 * location (owner only). Deleted and archived links are hidden from the
 * mapping view, so they aren't counted.
 */
@Injectable()
export class SquareAttentionService {
    constructor(
        @InjectRepository(SquareConnection)
        private readonly connectionRepo: Repository<SquareConnection>,
        @InjectRepository(SquareUnresolvedLine)
        private readonly lineRepo: Repository<SquareUnresolvedLine>,
        @InjectRepository(SquareOrderIssue)
        private readonly issueRepo: Repository<SquareOrderIssue>,
        @InjectRepository(SquareVariationLink)
        private readonly variationRepo: Repository<SquareVariationLink>,
        @InjectRepository(SquareModifierLink)
        private readonly modifierRepo: Repository<SquareModifierLink>,
        private readonly requestContextService: RequestContextService,
    ) {}

    async get(): Promise<SquareAttentionDto> {
        const locationIds = this.readableLocationIds();

        const [pendingLines, openIssues] = await Promise.all([
            this.countByLocation(
                this.lineRepo
                    .createQueryBuilder('row')
                    .where("row.status = 'pending'"),
                locationIds,
            ),
            this.countByLocation(
                this.issueRepo
                    .createQueryBuilder('row')
                    .where("row.status = 'open'")
                    .andWhere('row.locationId IS NOT NULL'),
                locationIds,
            ),
        ]);
        const locations: SquareLocationAttentionDto[] = [
            ...new Set([...pendingLines.keys(), ...openIssues.keys()]),
        ]
            .sort((a, b) => a - b)
            .map((locationId) => ({
                locationId,
                pendingLines: pendingLines.get(locationId) ?? 0,
                openIssues: openIssues.get(locationId) ?? 0,
            }));

        return {
            locations,
            connections: await this.connectionCounts(),
        };
    }

    /**
     * Link counts for every connection, plus open issues with no Petsi
     * location for an owner (only an owner can work them).
     */
    private async connectionCounts(): Promise<SquareConnectionAttentionDto[]> {
        const isOwner =
            this.requestContextService.get<boolean>('isOwner') === true;
        const liveVariations = () =>
            this.variationRepo
                .createQueryBuilder('row')
                .where('row.isDeleted = false')
                .andWhere('row.isArchived = false');
        const liveModifiers = () =>
            this.modifierRepo
                .createQueryBuilder('row')
                .where('row.isDeleted = false');

        const [
            connections,
            unmappedVariations,
            unmappedModifiers,
            unreviewedVariations,
            unreviewedModifiers,
            unlocatedIssues,
        ] = await Promise.all([
            this.connectionRepo.find({
                select: { id: true, businessId: true },
                order: { id: 'ASC' },
            }),
            // modifier_is_item takes its products from the modifiers
            countByConnection(
                liveVariations()
                    .andWhere('row.enabled = true')
                    .andWhere("row.modifierMode <> 'modifier_is_item'")
                    .andWhere(
                        '(row.menuItemId IS NULL OR row.menuItemSizeId IS NULL)',
                    ),
            ),
            countByConnection(
                liveModifiers()
                    .andWhere('row.enabled = true')
                    .andWhere("row.kind = 'item'")
                    .andWhere(
                        '(row.menuItemId IS NULL OR row.menuItemSizeId IS NULL)',
                    ),
            ),
            countByConnection(
                liveVariations().andWhere('row.reviewedAt IS NULL'),
            ),
            countByConnection(
                liveModifiers().andWhere('row.reviewedAt IS NULL'),
            ),
            isOwner
                ? countByConnection(
                      this.issueRepo
                          .createQueryBuilder('row')
                          .where("row.status = 'open'")
                          .andWhere('row.locationId IS NULL'),
                  )
                : null,
        ]);

        return connections.map(({ id, businessId }) => ({
            connectionId: id,
            businessId,
            unmappedLinks: {
                variations: unmappedVariations.get(id) ?? 0,
                modifiers: unmappedModifiers.get(id) ?? 0,
            },
            unreviewedLinks: {
                variations: unreviewedVariations.get(id) ?? 0,
                modifiers: unreviewedModifiers.get(id) ?? 0,
            },
            ...(unlocatedIssues && {
                unlocatedIssues: unlocatedIssues.get(id) ?? 0,
            }),
        }));
    }

    /** Row counts per `locationId`, within `locationIds` unless null. */
    private async countByLocation<T extends object>(
        query: SelectQueryBuilder<T>,
        locationIds: number[] | null,
    ): Promise<Map<number, number>> {
        if (locationIds?.length === 0) {
            return new Map();
        }
        if (locationIds) {
            query.andWhere('row.locationId IN (:...locationIds)', {
                locationIds,
            });
        }
        const rows = await query
            .select('row.locationId', 'locationId')
            .addSelect('COUNT(*)', 'count')
            .groupBy('row.locationId')
            .getRawMany<{ locationId: number; count: string }>();
        return new Map(
            rows.map((row) => [Number(row.locationId), Number(row.count)]),
        );
    }

    /** Null for an owner (every location), else the assigned ones. */
    private readableLocationIds(): number[] | null {
        if (this.requestContextService.get<boolean>('isOwner') === true) {
            return null;
        }
        return (
            this.requestContextService.get<{ locationId: number }[]>(
                'locations',
            ) ?? []
        ).map((l) => l.locationId);
    }
}

/** Row counts per `connectionId` (alias `row`). */
async function countByConnection<T extends object>(
    query: SelectQueryBuilder<T>,
): Promise<Map<number, number>> {
    const rows = await query
        .select('row.connectionId', 'connectionId')
        .addSelect('COUNT(*)', 'count')
        .groupBy('row.connectionId')
        .getRawMany<{ connectionId: number; count: string }>();
    return new Map(
        rows.map((row) => [Number(row.connectionId), Number(row.count)]),
    );
}
