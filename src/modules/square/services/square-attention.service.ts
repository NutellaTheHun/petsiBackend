import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import {
    SquareAttentionDto,
    SquareConnectionAttentionDto,
} from '../dto/square-attention.dto';
import { SquareConnection } from '../entities/square-connection.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareOrderIssue } from '../entities/square-order-issue.entity';
import { SquareUnresolvedLine } from '../entities/square-unresolved-line.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';

/**
 * The attention queue as data (there are no notifications): the pending
 * lines and open issues, plus per-connection counts of unmapped and
 * unreviewed links. Deleted and archived links are hidden from the mapping
 * view, so they aren't counted.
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
    ) {}

    async get(): Promise<SquareAttentionDto> {
        const [pendingLines, openIssues, connections] = await Promise.all([
            this.lineRepo.count({ where: { status: 'pending' } }),
            this.issueRepo.count({ where: { status: 'open' } }),
            this.connectionCounts(),
        ]);
        return { pendingLines, openIssues, connections };
    }

    /** Link counts for every connection. */
    private async connectionCounts(): Promise<SquareConnectionAttentionDto[]> {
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
        ] = await Promise.all([
            this.connectionRepo.find({
                select: { id: true },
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
        ]);

        return connections.map(({ id }) => ({
            connectionId: id,
            unmappedLinks: {
                variations: unmappedVariations.get(id) ?? 0,
                modifiers: unmappedModifiers.get(id) ?? 0,
            },
            unreviewedLinks: {
                variations: unreviewedVariations.get(id) ?? 0,
                modifiers: unreviewedModifiers.get(id) ?? 0,
            },
        }));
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
