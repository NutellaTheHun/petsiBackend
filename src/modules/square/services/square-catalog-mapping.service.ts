import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, In, IsNull, Repository } from 'typeorm';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import {
    MarkSquareLinksReviewedDto,
    SquareSizeAliasSuggestionDto,
    UpdateSquareModifierLinkMappingDto,
    UpdateSquareVariationLinkDto,
} from '../dto/square-catalog-mapping.dto';
import {
    SquareCategoryLinkDto,
    SquareModifierLinkDto,
    SquareSizeAliasDto,
    SquareVariationLinkDto,
} from '../dto/square-catalog.dto';
import { SquareCategoryLink } from '../entities/square-category-link.entity';
import { SquareItemHint } from '../entities/square-item-hint.entity';
import { SquareModifierLink } from '../entities/square-modifier-link.entity';
import { SquareSizeAlias } from '../entities/square-size-alias.entity';
import { SquareVariationLink } from '../entities/square-variation-link.entity';
import {
    isModifierMapped,
    ModifierMapping,
    modifierEnabledFromCategories,
} from '../utils/square-modifier-siblings';
import { groupByServesText } from '../utils/square-size-suggestions';
import { SquareModifierLinkValidator } from '../validators/square-modifier-link.validator';
import {
    SquareVariationLinkValidator,
    SquareVariationMapping,
} from '../validators/square-variation-link.validator';
import { SquareCatalogDerivationService } from './square-catalog-derivation.service';
import { SquareConnectionService } from './square-connection.service';
import { toModifierDto, toVariationDto } from './square-catalog.service';
import { SquareLineConversionService } from './square-line-conversion.service';
import { SquareModifierPropagationService } from './square-modifier-propagation.service';

/**
 * The catalog-mapping screen's writes, for one connection: an unknown
 * connection, or a row of another connection, is a 404. Every menu item and
 * size target must belong to the connection's business (`REFERENCE_NOT_FOUND`
 * otherwise, like a missing one). Every change that can map a variation link ends in
 * `afterMappingChange`, which re-derives `derived` links and hands newly
 * mapped ones to pending-line conversion.
 */
@Injectable()
export class SquareCatalogMappingService {
    constructor(
        @InjectRepository(SquareCategoryLink)
        private readonly categoryRepo: Repository<SquareCategoryLink>,
        @InjectRepository(SquareItemHint)
        private readonly hintRepo: Repository<SquareItemHint>,
        @InjectRepository(SquareSizeAlias)
        private readonly aliasRepo: Repository<SquareSizeAlias>,
        @InjectRepository(SquareVariationLink)
        private readonly variationRepo: Repository<SquareVariationLink>,
        @InjectRepository(SquareModifierLink)
        private readonly modifierRepo: Repository<SquareModifierLink>,
        @InjectRepository(MenuItem)
        private readonly menuItemRepo: Repository<MenuItem>,
        @InjectRepository(MenuItemSize)
        private readonly sizeRepo: Repository<MenuItemSize>,
        private readonly derivation: SquareCatalogDerivationService,
        private readonly lineConversion: SquareLineConversionService,
        private readonly validator: SquareVariationLinkValidator,
        private readonly modifierValidator: SquareModifierLinkValidator,
        private readonly modifierPropagation: SquareModifierPropagationService,
        private readonly connectionService: SquareConnectionService,
    ) {}

    /**
     * Sets or clears the menu item an item's derived variation links take,
     * and re-derives them. Manual links keep their mapping.
     */
    async setItemHint(
        connectionId: number,
        id: number,
        menuItemId: number | null,
    ): Promise<SquareVariationLinkDto[]> {
        const hint = await this.findOrThrow(this.hintRepo, connectionId, id);
        if (menuItemId != null) {
            this.enforceFound(
                await this.menuItemRepo.existsBy({
                    id: menuItemId,
                    businessId:
                        await this.connectionService.getBusinessId(
                            connectionId,
                        ),
                }),
                hint.id,
                menuItemId,
                'menuItemId',
            );
        }
        await this.hintRepo.update({ id: hint.id }, { menuItemId });
        await this.afterMappingChange(hint.connectionId);
        const links = await this.variationRepo.find({
            where: {
                connectionId: hint.connectionId,
                squareItemId: hint.squareItemId,
            },
            order: { squareVariationName: 'ASC', id: 'ASC' },
        });
        return links.map(toVariationDto);
    }

    /**
     * Sets or clears the size a normalized Square variation name means, and
     * re-derives every derived link with that name.
     */
    async setSizeAlias(
        connectionId: number,
        id: number,
        menuItemSizeId: number | null,
    ): Promise<SquareSizeAliasDto> {
        const alias = await this.findOrThrow(this.aliasRepo, connectionId, id);
        if (menuItemSizeId != null) {
            this.enforceFound(
                await this.sizeRepo.existsBy({
                    id: menuItemSizeId,
                    businessId:
                        await this.connectionService.getBusinessId(
                            connectionId,
                        ),
                }),
                alias.id,
                menuItemSizeId,
                'menuItemSizeId',
            );
        }
        await this.aliasRepo.update({ id: alias.id }, { menuItemSizeId });
        await this.afterMappingChange(alias.connectionId);
        return toAliasDto({ ...alias, menuItemSizeId });
    }

    /**
     * A manual override: the link becomes `manual` (hint, alias and category
     * changes no longer touch it) and reviewed. Omitted fields keep their
     * current value; the resulting mapping is validated as a whole.
     */
    async overrideVariationLink(
        connectionId: number,
        id: number,
        dto: UpdateSquareVariationLinkDto,
    ): Promise<SquareVariationLinkDto> {
        const link = await this.findOrThrow(
            this.variationRepo,
            connectionId,
            id,
        );
        const mapping: SquareVariationMapping = {
            menuItemId:
                dto.menuItemId !== undefined ? dto.menuItemId : link.menuItemId,
            menuItemSizeId:
                dto.menuItemSizeId !== undefined
                    ? dto.menuItemSizeId
                    : link.menuItemSizeId,
            modifierMode: dto.modifierMode ?? link.modifierMode,
        };
        const errorMap = await this.validator.validate(
            link,
            mapping,
            await this.connectionService.getBusinessId(connectionId),
        );
        if (errorMap) {
            throw new ValidationException(errorMap);
        }
        await this.variationRepo.update(
            { id: link.id },
            {
                ...mapping,
                enabled: dto.enabled ?? link.enabled,
                mappingSource: 'manual',
                reviewedAt: new Date(),
            },
        );
        const updated = await this.variationRepo.findOneByOrFail({
            id: link.id,
        });
        if (!updated.enabled) {
            // Future lines are skipped; waiting ones are dismissed
            await this.lineConversion.dismissPendingForVariation(
                updated.connectionId,
                updated.squareVariationId,
            );
        } else {
            // Any change (mapping, size, mode) can place waiting lines
            await this.lineConversion.convertForVariationLinks(
                updated.connectionId,
                [updated.id],
            );
        }
        return toVariationDto(updated);
    }

    /**
     * Hands a manual link back to derivation: its mapping comes from the item
     * hint and size alias again, and its `enabled` from its category link,
     * as if it had never been overridden.
     */
    async resetVariationLink(
        connectionId: number,
        id: number,
    ): Promise<SquareVariationLinkDto> {
        const link = await this.findOrThrow(
            this.variationRepo,
            connectionId,
            id,
        );
        if (link.mappingSource === 'manual') {
            await this.variationRepo.update(
                { id: link.id },
                {
                    mappingSource: 'derived',
                    enabled: await this.categoryEnabledFor(link),
                    reviewedAt: new Date(),
                },
            );
            await this.afterMappingChange(link.connectionId);
        }
        return toVariationDto(
            await this.variationRepo.findOneByOrFail({ id: link.id }),
        );
    }

    /**
     * Maps a modifier link to a menu item and size, ignores it, or clears it
     * (`kind: 'item'` with no ids). The link becomes `manual` and reviewed,
     * and the same choice goes to its non-manual siblings (same name, a list
     * on the same Square item), which are marked reviewed too. Returns the
     * link followed by the siblings it changed.
     */
    async setModifierMapping(
        connectionId: number,
        id: number,
        dto: UpdateSquareModifierLinkMappingDto,
    ): Promise<SquareModifierLinkDto[]> {
        const link = await this.findOrThrow(
            this.modifierRepo,
            connectionId,
            id,
        );
        const mapping: ModifierMapping = {
            kind: dto.kind,
            menuItemId: dto.menuItemId ?? null,
            menuItemSizeId: dto.menuItemSizeId ?? null,
        };
        const errorMap = await this.modifierValidator.validate(
            link,
            mapping,
            await this.connectionService.getBusinessId(connectionId),
        );
        if (errorMap) {
            throw new ValidationException(errorMap);
        }
        const reviewedAt = new Date();
        await this.modifierRepo.update(
            { id: link.id },
            { ...mapping, mappingSource: 'manual', reviewedAt },
        );
        const updated = await this.modifierRepo.findOneByOrFail({
            id: link.id,
        });
        const siblingIds = await this.modifierPropagation.propagateFrom(
            updated,
            reviewedAt,
        );
        if (isModifierMapped(mapping)) {
            await this.lineConversion.convertForModifierLinks(
                updated.connectionId,
                [updated.id, ...siblingIds],
            );
        }
        const siblings =
            siblingIds.length > 0
                ? await this.modifierRepo.find({
                      where: { id: In(siblingIds) },
                      order: { id: 'ASC' },
                  })
                : [];
        return [updated, ...siblings].map(toModifierDto);
    }

    /**
     * Enables or disables one modifier link. Like a variation override, it
     * makes the link `manual` (category toggles and propagation no longer
     * touch it) and reviewed; siblings are not changed.
     */
    async setModifierEnabled(
        connectionId: number,
        id: number,
        enabled: boolean,
    ): Promise<SquareModifierLinkDto> {
        const link = await this.findOrThrow(
            this.modifierRepo,
            connectionId,
            id,
        );
        await this.modifierRepo.update(
            { id: link.id },
            { enabled, mappingSource: 'manual', reviewedAt: new Date() },
        );
        if (!enabled) {
            // A disabled modifier no longer blocks its lines
            await this.lineConversion.convertForModifierLinks(
                link.connectionId,
                [link.id],
            );
        }
        return toModifierDto(
            await this.modifierRepo.findOneByOrFail({ id: link.id }),
        );
    }

    /**
     * Enables or disables a category: its non-manual variation links follow,
     * and the catalog sync gives new links in it this `enabled`. Non-manual
     * modifier links on its items are recomputed from all their items'
     * categories (disabled only when every one is disabled).
     */
    async setCategoryEnabled(
        connectionId: number,
        id: number,
        enabled: boolean,
    ): Promise<SquareCategoryLinkDto> {
        const category = await this.findOrThrow(
            this.categoryRepo,
            connectionId,
            id,
        );
        await this.categoryRepo.update({ id: category.id }, { enabled });
        const itemIds = (
            await this.hintRepo.find({
                where: {
                    connectionId: category.connectionId,
                    squareCategoryId: category.squareCategoryId,
                },
                select: { squareItemId: true },
            })
        ).map((hint) => hint.squareItemId);
        if (itemIds.length > 0) {
            await this.variationRepo.update(
                {
                    connectionId: category.connectionId,
                    squareItemId: In(itemIds),
                    mappingSource: 'derived',
                },
                { enabled },
            );
        }
        await this.recomputeModifierEnabled(category.connectionId, itemIds);
        return {
            id: category.id,
            squareCategoryId: category.squareCategoryId,
            squareName: category.squareName,
            enabled,
        };
    }

    /** Marks the connection's variation and modifier links as reviewed; ids of another connection are ignored. */
    async markReviewed(
        connectionId: number,
        dto: MarkSquareLinksReviewedDto,
    ): Promise<void> {
        await this.connectionService.getById(connectionId);
        const reviewedAt = new Date();
        if (dto.variationLinkIds?.length) {
            await this.variationRepo.update(
                {
                    connectionId,
                    id: In(dto.variationLinkIds),
                    reviewedAt: IsNull(),
                },
                { reviewedAt },
            );
        }
        if (dto.modifierLinkIds?.length) {
            await this.modifierRepo.update(
                {
                    connectionId,
                    id: In(dto.modifierLinkIds),
                    reviewedAt: IsNull(),
                },
                { reviewedAt },
            );
        }
    }

    /** Size aliases whose names differ only in their "serves N" text. */
    async findSizeAliasSuggestions(
        connectionId: number,
    ): Promise<SquareSizeAliasSuggestionDto[]> {
        await this.connectionService.getById(connectionId);
        const aliases = await this.aliasRepo.find({
            where: { connectionId },
            order: { squareVariationName: 'ASC', id: 'ASC' },
        });
        return groupByServesText(aliases, (a) => a.squareVariationName).map(
            ({ baseName, rows }) => ({
                baseName,
                aliases: rows.map(toAliasDto),
            }),
        );
    }

    /**
     * Re-derives the connection's derived links, then converts pending lines on
     * the links that became mapped: the hook task 15 fills in.
     */
    private async afterMappingChange(connectionId: number): Promise<void> {
        const { newlyMappedLinkIds } =
            await this.derivation.deriveForConnection(connectionId);
        if (newlyMappedLinkIds.length > 0) {
            await this.lineConversion.convertForVariationLinks(
                connectionId,
                newlyMappedLinkIds,
            );
        }
    }

    /** Non-manual modifier links on these items take their categories' `enabled`. */
    private async recomputeModifierEnabled(
        connectionId: number,
        squareItemIds: string[],
    ): Promise<void> {
        if (squareItemIds.length === 0) {
            return;
        }
        const links = await this.modifierRepo
            .createQueryBuilder('m')
            .where('m.connectionId = :connectionId', { connectionId })
            .andWhere("m.mappingSource = 'derived'")
            .andWhere('m.squareItemIds && :itemIds', {
                itemIds: squareItemIds,
            })
            .getMany();
        if (links.length === 0) {
            return;
        }
        const categoryIdByItem = new Map(
            (await this.hintRepo.find({ where: { connectionId } })).map((h) => [
                h.squareItemId,
                h.squareCategoryId,
            ]),
        );
        const categoryEnabled = new Map(
            (await this.categoryRepo.find({ where: { connectionId } })).map(
                (c) => [c.squareCategoryId, c.enabled],
            ),
        );
        for (const enabled of [true, false]) {
            const ids = links
                .filter(
                    (link) =>
                        modifierEnabledFromCategories(
                            link.squareItemIds,
                            categoryIdByItem,
                            categoryEnabled,
                        ) === enabled && link.enabled !== enabled,
                )
                .map((link) => link.id);
            if (ids.length > 0) {
                await this.modifierRepo.update(
                    { id: In(ids), mappingSource: 'derived' },
                    { enabled },
                );
            }
        }
    }

    /** A new link's `enabled`: its category link's, or `true` without one. */
    private async categoryEnabledFor(
        link: SquareVariationLink,
    ): Promise<boolean> {
        const hint = await this.hintRepo.findOne({
            where: {
                connectionId: link.connectionId,
                squareItemId: link.squareItemId,
            },
        });
        if (hint?.squareCategoryId == null) {
            return true;
        }
        const category = await this.categoryRepo.findOne({
            where: {
                connectionId: link.connectionId,
                squareCategoryId: hint.squareCategoryId,
            },
        });
        return category?.enabled ?? true;
    }

    /** `REFERENCE_NOT_FOUND` on `field` unless the Petsi row was found. */
    private enforceFound(
        found: boolean,
        linkId: number,
        id: number,
        field: string,
    ): void {
        if (!found) {
            const errorMap = new ValidationErrorMap(linkId);
            errorMap.addError('REFERENCE_NOT_FOUND', undefined, [field], {
                value: id,
            });
            throw new ValidationException(errorMap);
        }
    }

    private async findOrThrow<T extends { id: number; connectionId: number }>(
        repo: Repository<T>,
        connectionId: number,
        id: number,
    ): Promise<T> {
        const row = await repo.findOne({
            where: { id, connectionId } as FindOptionsWhere<T>,
        });
        if (!row) {
            throw new NotFoundException();
        }
        return row;
    }
}

function toAliasDto(alias: SquareSizeAlias): SquareSizeAliasDto {
    return {
        id: alias.id,
        squareVariationName: alias.squareVariationName,
        menuItemSizeId: alias.menuItemSizeId,
    };
}
