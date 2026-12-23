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
import { InventoryItemVendorDto } from '../dto/inventory-item-vendor/inventory-item-vendor.dto';
import { InventoryItem } from './inventory-item.entity';

export type InventoryItemVendorEntity = EntityBase<
    InventoryItemVendor,
    InventoryItemVendorDto
>;

/**
 * The vendor that provides an {@link InventoryItem}
 */
@Entity()
@Unique(['name'])
export class InventoryItemVendor {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    @ApiProperty({ example: 'Dollar Tree', description: 'Name of the vendor' })
    @Column()
    name: string;

    /**
     * List of all {@link InventoryItem} provided by vendor.
     */
    @ApiProperty({
        example: [inventoryItemExample(new Set<string>(), true)],
        description: 'InventoryItems from the vendor',
        type: () => InventoryItem,
        isArray: true,
    })
    @OneToMany(() => InventoryItem, (item) => item.vendor)
    inventoryItems: InventoryItem[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
