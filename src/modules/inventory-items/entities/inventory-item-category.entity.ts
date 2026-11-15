import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinColumn,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { Business } from '../../businesses/entities/business.entity';
import { inventoryItemExample } from '../../../common/swagger/examples/inventory-items/inventory-item.example';
import { CreateInventoryItemCategoryDto } from '../dto/inventory-item-category/create-inventory-item-category.dto';
import { UpdateInventoryItemCategoryDto } from '../dto/inventory-item-category/update-inventory-item-category.dto';
import { InventoryItem } from './inventory-item.entity';

export type InventoryItemCategoryEntity = EntityBase<
    InventoryItemCategory,
    CreateInventoryItemCategoryDto,
    UpdateInventoryItemCategoryDto
>;

/**
 * Category to {@link InventoryItem}
 * - Example: "paper goods", "frozen", "cleaning", "produce"
 */
@Entity()
@Unique(['businessId', 'name'])
export class InventoryItemCategory {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this category belongs to. Set on create and never changed.
     * Restrict: a business that still has categories can't be deleted.
     */
    @ManyToOne(() => Business, { onDelete: 'RESTRICT', nullable: false })
    @JoinColumn({ name: 'businessId' })
    business?: Business;

    /**
     * Scalar FK for `business`.
     */
    @ApiProperty({
        example: 1,
        description: 'The Business this entity belongs to',
    })
    @Column()
    businessId: number;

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
}
