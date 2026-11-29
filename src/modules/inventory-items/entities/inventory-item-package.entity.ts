import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { Business } from '../../businesses/entities/business.entity';
import { InventoryItemPackageDto } from '../dto/inventory-item-package/inventory-item-package.dto';

export type InventoryItemPackageEntity = EntityBase<
    InventoryItemPackage,
    InventoryItemPackageDto,
    InventoryItemPackageDto
>;

/**
 * The type of packaging an {@link InventoryItem} is counted in when when mapping to an {@link InventoryAreaItem}
 * - example: "box", "bag", "ea", "can"
 */
@Entity()
@Unique(['businessId', 'name'])
export class InventoryItemPackage {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this package belongs to. Set on create and never changed.
     * Restrict: a business that still has packages can't be deleted.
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

    @ApiProperty({
        example: 'Box',
        description: 'Name description of a package type',
    })
    @Column()
    name: string;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
