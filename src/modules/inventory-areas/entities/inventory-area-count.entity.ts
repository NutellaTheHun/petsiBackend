import { ApiProperty } from '@nestjs/swagger';
import { IsArray } from 'class-validator';
import {
    Column,
    CreateDateColumn,
    Entity,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { inventoryAreaItemExample } from '../../../common/swagger/examples/inventory-areas/inventory-area-item.example';
import { inventoryAreaExample } from '../../../common/swagger/examples/inventory-areas/inventory-area.example';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { InventoryAreaCountDto } from '../dto/inventory-area-count/inventory-area-count.dto';
import { InventoryAreaItem } from './inventory-area-item.entity';
import { InventoryArea } from './inventory-area.entity';

export type InventoryAreaCountEntity = EntityBase<
    InventoryAreaCount,
    InventoryAreaCountDto,
    InventoryAreaCountDto
>;

/**
 * The event of counting {@link InventoryItem} in an {@link InventoryArea}.
 *
 * Associates a list of {@link InventoryAreaItem} at a time counted, with an {@link InventoryArea}.
 */
@Entity()
export class InventoryAreaCount {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Location this count belongs to. Denormalized scalar column (not a
     * relation) so location filtering never needs a join. Its business is the
     * location's business.
     */
    @ApiProperty({
        example: 1,
        description: 'The Location this entity belongs to',
    })
    @Column()
    locationId: number;

    /**
     * The date the {@link InventoryAreaCount} occurs (automatically handled by the database)
     */
    @ApiProperty({
        example: '2025-06-05T23:00:17.814Z',
        description: 'The date the count was taken',
    })
    @CreateDateColumn()
    countDate: Date;

    /**
     * Reference of the {@link InventoryArea} where the inventory count occurs.
     */
    @ApiProperty({
        example: inventoryAreaExample(new Set<string>(), true),
        description: 'The area where the count was taken',
        type: () => InventoryArea,
    })
    @ManyToOne(() => InventoryArea, {
        onDelete: 'CASCADE',
        orphanedRowAction: 'disable',
    })
    inventoryArea: InventoryArea;

    /**
     * The record of counted items and their quantites, in the form of {@link InventoryAreaItem}, resulting from the inventory count.
     */
    @ApiProperty({
        example: [inventoryAreaItemExample(new Set<string>(), false)],
        description: 'Inventory items that were recorded during the count.',
        type: () => [InventoryAreaItem],
    })
    @OneToMany(() => InventoryAreaItem, (item) => item.parentInventoryCount, {
        cascade: true,
    })
    @IsArray()
    countedInventoryItems: InventoryAreaItem[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
