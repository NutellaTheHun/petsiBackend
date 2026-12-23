import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    OneToMany,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { inventoryItemExample } from '../../../common/swagger/examples/inventory-items/inventory-item.example';
import { InventoryItemCategoryDto } from '../dto/inventory-item-category/inventory-item-category.dto';
import { InventoryItem } from './inventory-item.entity';

export type InventoryItemCategoryEntity = EntityBase<
    InventoryItemCategory,
    InventoryItemCategoryDto
>;

/**
 * Category to {@link InventoryItem}
 * - Example: "paper goods", "frozen", "cleaning", "produce"
 */
@Entity()
@Unique(['name'])
export class InventoryItemCategory {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    @ApiProperty({ example: 'Produce', description: 'Name of the category' })
    @Column()
    name: string;

    /**
     * Hold reference to all {@link InventoryItem} under it's category.
     *
     * Is updated through the creation/modification/deletion of {@link InventoryItem}
     */
    @ApiProperty({
        example: [inventoryItemExample(new Set<string>(), true)],
        description: 'List of items referencing the category instance',
        type: () => InventoryItem,
        isArray: true,
    })
    @OneToMany(() => InventoryItem, (item) => item.category)
    inventoryItems: InventoryItem[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
