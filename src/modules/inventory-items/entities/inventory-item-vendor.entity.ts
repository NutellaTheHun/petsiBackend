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
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { Business } from '../../businesses/entities/business.entity';
import { inventoryItemExample } from '../../../common/swagger/examples/inventory-items/inventory-item.example';
import { InventoryItemVendorDto } from '../dto/inventory-item-vendor/inventory-item-vendor.dto';
import { InventoryItem } from './inventory-item.entity';

export type InventoryItemVendorEntity = EntityBase<
    InventoryItemVendor,
    InventoryItemVendorDto,
    InventoryItemVendorDto
>;

/**
 * The vendor that provides an {@link InventoryItem}
 */
@Entity()
@Unique(['businessId', 'name'])
export class InventoryItemVendor {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this vendor belongs to. Set on create and never changed.
     * Restrict: a business that still has vendors can't be deleted.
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
