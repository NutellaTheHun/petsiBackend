import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    EntityManager,
    MoreThanOrEqual,
    Repository,
    SelectQueryBuilder,
} from 'typeorm';
import { syncChildren } from '../../../common/base/child-sync';
import { ServiceBase } from '../../../common/base/service.base';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import {
    DynamicPropertyConfig,
    ValueType,
} from '../../dynamic-properties/entities/dynamic-property-config.entity';
import { OrderContainerItem } from '../../orders/entities/order-container-item.entity';
import { OrderMenuItem } from '../../orders/entities/order-menu-item.entity';
import { ORDER_STATUSES } from '../../orders/utils/order-statuses';
import { RequestContextService } from '../../request-context/RequestContextService';
import { REVISION_ENTITY_TYPES } from '../../revision-history/constants/revision-entity-type';
import { RevisionHistoryService } from '../../revision-history/revision-history.service';
import {
    buildCreatedChangeLog,
    buildRevertedChangeLog,
    buildSnapshotUpdatedChangeLog,
    PersistedChangeLog,
} from '../../revision-history/utils/change-log-builder';
import { getRevisionActor } from '../../revision-history/utils/revision-actor.util';
import { diffSnapshots } from '../../revision-history/utils/snapshot-diff';
import { MenuItemContainerItemRowDto } from '../dto/menu-item-container-item/menu-item-container-item-row.dto';
import { CreateMenuItemDto } from '../dto/menu-item/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/menu-item/update-menu-item.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { MenuItemContainerItem } from '../entities/menu-item-container-item.entity';
import { MenuItemDynamicPropertyValue } from '../entities/menu-item-dynamic-property-value.entity';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { MenuItem, MenuItemEntity } from '../entities/menu-item.entity';
import {
    applyMenuItemContainerItemFields,
    buildMenuItemContainerItem,
} from '../utils/menu-item-container-item-row';
import { MENU_ITEM_TYPES } from '../utils/menu-item-type';
import {
    isMenuItemSnapshotV1,
    MenuItemSnapshotV1,
} from '../utils/snapshots/menu-item-snapshot.v1';
import {
    isMenuItemSnapshotV2,
    MenuItemSnapshotV2,
} from '../utils/snapshots/menu-item-snapshot.v2';
import {
    isMenuItemSnapshotV3,
    MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION,
    menuItemToSnapshotV3,
    MenuItemSnapshotV3,
} from '../utils/snapshots/menu-item-snapshot.v3';
import { MenuItemValidator } from '../validators/menu-item.validator';

/**
 * A menu item's `containerMenuItems` is a full set of
 * `MenuItemContainerItemRowDto` rows, synced with `syncChildren`: rows
 * without `id` are created, rows with `id` update that line, and lines left
 * out are deleted.
 *
 * Revision history is computed from snapshots: the before-snapshot is taken
 * from the tree `update` loads, the after-snapshot from an in-transaction
 * reload, and `diffSnapshots` of the two is the change log. An empty diff (a
 * request echoing the stored item) writes no revision.
 */
@Injectable()
export class MenuItemService extends ServiceBase<MenuItemEntity> {
    constructor(
        @InjectRepository(MenuItem)
        repo: Repository<MenuItem>,
        requestContextService: RequestContextService,
        validator: MenuItemValidator,

        @InjectRepository(OrderMenuItem)
        private readonly orderMenuItemRepo: Repository<OrderMenuItem>,
        @InjectRepository(OrderContainerItem)
        private readonly orderContainerItemRepo: Repository<OrderContainerItem>,
        private readonly revisionHistoryService: RevisionHistoryService,
    ) {
        super(repo, 'MenuItemService', requestContextService, validator);
    }

    protected async createEntity(
        dto: CreateMenuItemDto,
        manager: EntityManager,
    ): Promise<MenuItem> {
        const category =
            dto.categoryId != null
                ? await manager.findOne(MenuItemCategory, {
                      where: { id: dto.categoryId },
                  })
                : null;

        const entity = manager.create(MenuItem, {
            type: dto.type,
            category: category
                ? manager.create(MenuItemCategory, { id: dto.categoryId! })
                : null,
            name: dto.name,
            sizes: dto.sizeIds.map((id) =>
                manager.create(MenuItemSize, { id }),
            ),
            variableMaxAmount: dto.variableMaxAmount ?? null,
            businessId: dto.businessId,
        });

        // Saved first: container lines need the menu item's id.
        const savedResult = await manager.save(entity);
        await this.syncContainerMenuItems(
            manager,
            savedResult,
            [],
            dto.containerMenuItems ?? [],
        );
        const saved = await manager.save(savedResult);

        if (dto.dynamicProperties?.length) {
            await this.persistDynamicPropertyValues(
                manager,
                saved.id,
                dto.dynamicProperties,
                'create',
            );
        }

        return saved;
    }

    protected async updateEntity(
        dto: UpdateMenuItemDto,
        manager: EntityManager,
        entity: MenuItem,
    ): Promise<void> {
        if (dto.categoryId !== undefined) {
            if (dto.categoryId === null) {
                entity.category = null;
            } else {
                const exists = await manager.findOne(MenuItemCategory, {
                    where: { id: dto.categoryId },
                });
                entity.category = exists
                    ? manager.create(MenuItemCategory, { id: dto.categoryId })
                    : null;
            }
        }

        if (dto.name !== undefined) {
            entity.name = dto.name;
        }

        if (dto.variableMaxAmount !== undefined) {
            entity.variableMaxAmount = dto.variableMaxAmount;
        }

        // A container turned single loses its lines and variableMaxAmount,
        // and pending orders of it lose their container breakdown.
        let containerRows = dto.containerMenuItems;
        if (dto.type !== undefined) {
            const becomesSingle =
                dto.type === MENU_ITEM_TYPES.SINGLE &&
                entity.type !== MENU_ITEM_TYPES.SINGLE;
            entity.type = dto.type;
            if (becomesSingle) {
                containerRows = [];
                entity.variableMaxAmount = null;
                await this.syncOrderMenuItems(entity.id);
            }
        }

        if (dto.sizeIds !== undefined) {
            entity.sizes = dto.sizeIds.map((id) =>
                manager.create(MenuItemSize, { id }),
            );
        }

        // A present array is the full set; omitted leaves the lines alone.
        if (containerRows !== undefined) {
            await this.syncContainerMenuItems(
                manager,
                entity,
                entity.containerMenuItems ?? [],
                containerRows,
            );
        }

        if (dto.dynamicProperties !== undefined) {
            await this.persistDynamicPropertyValues(
                manager,
                entity.id,
                dto.dynamicProperties,
                'update',
            );
        }

        await manager.save(entity);
    }

    private async syncContainerMenuItems(
        manager: EntityManager,
        menuItem: MenuItem,
        current: MenuItemContainerItem[],
        rows: MenuItemContainerItemRowDto[],
    ): Promise<void> {
        await syncChildren(manager, {
            childClass: MenuItemContainerItem,
            parent: menuItem,
            relation: 'containerMenuItems',
            current,
            rows,
            create: (row) => buildMenuItemContainerItem(manager, menuItem, row),
            update: (line, row) =>
                applyMenuItemContainerItemFields(manager, line, row),
        });
    }

    private async persistDynamicPropertyValues(
        manager: EntityManager,
        menuItemId: number,
        entries: { configId: number; value: string | null }[],
        mode: 'create' | 'update',
    ): Promise<void> {
        for (const dp of entries) {
            if (dp.value === null) {
                if (mode === 'update') {
                    await manager.delete(MenuItemDynamicPropertyValue, {
                        menuItem: { id: menuItemId },
                        config: { id: dp.configId },
                    });
                }
                continue;
            }

            const config = await manager.findOne(DynamicPropertyConfig, {
                where: { id: dp.configId },
            });
            if (!config) continue;

            let row = await manager.findOne(MenuItemDynamicPropertyValue, {
                where: {
                    menuItem: { id: menuItemId },
                    config: { id: dp.configId },
                },
            });

            if (!row) {
                row = manager.create(MenuItemDynamicPropertyValue, {
                    menuItem: manager.create(MenuItem, { id: menuItemId }),
                    config: manager.create(DynamicPropertyConfig, {
                        id: dp.configId,
                    }),
                });
            }

            if (config.valueType === ValueType.EntityReference) {
                row.valueText = null;
                row.valueEntity = manager.create(MenuItem, {
                    id: parseInt(dp.value, 10),
                });
            } else {
                row.valueText = dp.value;
                row.valueEntity = null;
            }

            await manager.save(row);
        }
    }

    private async syncOrderMenuItems(id: number) {
        const activeOrderItems = await this.orderMenuItemRepo.find({
            select: { id: true },
            where: {
                menuItem: { id },
                parentOrder: {
                    isFrozen: false,
                    status: ORDER_STATUSES.ACTIVE,
                    fulfillmentDate: MoreThanOrEqual(new Date()),
                },
            },
        });

        for (const orderItem of activeOrderItems) {
            await this.orderContainerItemRepo.delete({
                parentOrderMenuItem: { id: orderItem.id },
            });
        }
    }

    protected async afterCreateInTransaction(
        manager: EntityManager,
        entity: MenuItem,
    ): Promise<void> {
        const full = await this.loadSnapshotTree(manager, entity.id);
        if (!full) {
            return;
        }
        await this.appendRevision(
            manager,
            full,
            buildCreatedChangeLog(getRevisionActor(this.requestContextService)),
        );
    }

    /** The before-snapshot, from the tree `update` loaded (`getUpdateDiffRelations`). */
    protected captureBeforeUpdate(entity: MenuItem): MenuItemSnapshotV3 {
        return menuItemToSnapshotV3(entity);
    }

    protected async afterUpdateInTransaction(
        manager: EntityManager,
        entity: MenuItem,
        ctx: { before?: unknown },
    ): Promise<void> {
        const before = ctx.before as MenuItemSnapshotV3 | undefined;
        const full = await this.loadSnapshotTree(manager, entity.id);
        if (!before || !full) {
            return;
        }
        const changes = diffSnapshots(before, menuItemToSnapshotV3(full));
        if (!changes.length) {
            return;
        }
        await this.appendRevision(
            manager,
            full,
            buildSnapshotUpdatedChangeLog(
                changes,
                MENU_ITEM_SNAPSHOT_V3_PAYLOAD_VERSION,
                getRevisionActor(this.requestContextService),
            ),
        );
    }

    private async loadSnapshotTree(
        manager: EntityManager,
        id: number,
    ): Promise<MenuItem | null> {
        return manager.findOne(MenuItem, {
            where: { id },
            relations: this.getUpdateDiffRelations(),
        });
    }

    private async appendRevision(
        manager: EntityManager,
        full: MenuItem,
        changeLog: PersistedChangeLog,
    ): Promise<void> {
        await this.revisionHistoryService.appendRevision(manager, {
            entityType: REVISION_ENTITY_TYPES.MENU_ITEM,
            entityId: full.id,
            changeLog,
            payload: menuItemToSnapshotV3(full) as unknown as Record<
                string,
                unknown
            >,
        });
    }

    async applyMenuItemSnapshotV1(
        manager: EntityManager,
        entity: MenuItem,
        snap: MenuItemSnapshotV1,
    ): Promise<void> {
        entity.name = snap.name;
        entity.type = snap.type;

        if (snap.categoryId != null) {
            const exists = await manager.findOne(MenuItemCategory, {
                where: { id: snap.categoryId },
            });
            entity.category = exists
                ? manager.create(MenuItemCategory, { id: snap.categoryId })
                : null;
        } else {
            entity.category = null;
        }

        entity.sizes = snap.sizeIds.map((id) =>
            manager.create(MenuItemSize, { id }),
        );
        entity.variableMaxAmount = snap.variableMaxAmount;

        // The snapshot's lines replace the current ones wholesale (new ids).
        await manager.delete(MenuItemContainerItem, {
            parentMenuItem: { id: entity.id },
        });
        entity.containerMenuItems = snap.containerItems.map((line) =>
            buildMenuItemContainerItem(manager, entity, {
                parentItemSizeId: line.parentItemSizeId,
                containedMenuItemId: line.containedMenuItemId,
                containedItemSizeId: line.containedItemSizeId,
                quantity: line.quantity,
            }),
        );

        await manager.save(entity);
    }

    async applyMenuItemSnapshotV2(
        manager: EntityManager,
        entity: MenuItem,
        snap: MenuItemSnapshotV2,
    ): Promise<void> {
        await this.applyMenuItemSnapshotV1(
            manager,
            entity,
            snap as unknown as MenuItemSnapshotV1,
        );

        const existing = await manager.find(MenuItemDynamicPropertyValue, {
            where: { menuItem: { id: entity.id } },
        });
        for (const row of existing) {
            await manager.remove(row);
        }

        for (const dp of snap.dynamicProperties) {
            const row = manager.create(MenuItemDynamicPropertyValue, {
                menuItem: manager.create(MenuItem, { id: entity.id }),
                config: manager.create(DynamicPropertyConfig, {
                    id: dp.configId,
                }),
                valueText: dp.valueText,
                valueEntity:
                    dp.valueEntityId != null
                        ? manager.create(MenuItem, { id: dp.valueEntityId })
                        : null,
            });
            await manager.save(row);
        }
    }

    async revertToRevision(
        menuItemId: number,
        targetRevisionNumber: number,
    ): Promise<MenuItem> {
        // The menu item must exist before touching revision history.
        await this.findOne(menuItemId);

        const row = await this.revisionHistoryService.getRevisionRow(
            REVISION_ENTITY_TYPES.MENU_ITEM,
            menuItemId,
            targetRevisionNumber,
        );
        if (!row) {
            throw new NotFoundException(
                `Revision ${targetRevisionNumber} not found for menu item ${menuItemId}`,
            );
        }
        const payload = row.payload;
        if (
            !isMenuItemSnapshotV1(payload) &&
            !isMenuItemSnapshotV2(payload) &&
            !isMenuItemSnapshotV3(payload)
        ) {
            throw new BadRequestException(
                'Unsupported or invalid menu item snapshot payload',
            );
        }

        await this.entityRepo.manager.transaction(async (manager) => {
            const entity = await this.loadSnapshotTree(manager, menuItemId);
            if (!entity) {
                throw new NotFoundException();
            }
            if (isMenuItemSnapshotV1(payload)) {
                await this.applyMenuItemSnapshotV1(manager, entity, payload);
            } else {
                // V3 is V2 plus row ids, which revert doesn't use
                await this.applyMenuItemSnapshotV2(
                    manager,
                    entity,
                    payload as MenuItemSnapshotV2,
                );
            }
            const full = await this.loadSnapshotTree(manager, menuItemId);
            if (!full) {
                throw new NotFoundException();
            }
            await this.appendRevision(
                manager,
                full,
                buildRevertedChangeLog(
                    targetRevisionNumber,
                    getRevisionActor(this.requestContextService),
                ),
            );
        });
        await this.invalidateCache([menuItemId]);

        const result = await this.entityRepo.findOne({
            where: { id: menuItemId },
            relations: this.getUpdateDiffRelations(),
        });
        if (!result) {
            throw new NotFoundException();
        }
        return result;
    }

    protected applySearch(
        query: SelectQueryBuilder<MenuItem>,
        search: string,
    ): void {
        query.andWhere('(LOWER(entity.name) LIKE :search)', {
            search: `%${search.toLowerCase()}%`,
        });
    }

    protected applyFilters(
        query: SelectQueryBuilder<MenuItem>,
        filters: Record<string, string[]>,
    ): void {
        if (filters.category && filters.category.length > 0) {
            query.andWhere('entity.category IN (:...categories)', {
                categories: filters.category,
            });
        }
        if (filters.type && filters.type.length > 0) {
            query.andWhere('entity.type IN (:...types)', {
                types: filters.type,
            });
        }
    }

    protected applySortBy(
        query: SelectQueryBuilder<MenuItem>,
        sortBy: string,
        sortOrder: 'ASC' | 'DESC',
    ): void {
        if (sortBy === 'name') {
            query.orderBy(`entity.${sortBy}`, sortOrder);
        }
        if (sortBy === 'category') {
            query.leftJoinAndSelect('entity.category', 'menuItemCategory');
            query.orderBy(`menuItemCategory.name`, sortOrder, 'NULLS LAST');
        }
    }

    protected getUpdateDiffRelations(): string[] {
        return [
            'category',
            'sizes',
            'containerMenuItems',
            'containerMenuItems.containedMenuItem',
            'containerMenuItems.containedItemSize',
            'containerMenuItems.parentItemSize',
            'dynamicPropertyValues',
            'dynamicPropertyValues.config',
        ];
    }

    async findAll(options?: {
        relations?: string[];
        limit?: number;
        cursor?: string;
        sortBy?: string;
        sortOrder?: 'ASC' | 'DESC';
        search?: string;
        filters?: string[];
        dateBy?: string;
        startDate?: string;
        endDate?: string;
    }): Promise<PaginatedResult<MenuItem>> {
        return super.findAll({
            ...options,
            relations: [
                'dynamicPropertyValues',
                'dynamicPropertyValues.config',
                'dynamicPropertyValues.config.valueEntityCategory',
                ...(options?.relations ?? []),
            ],
        });
    }
}
