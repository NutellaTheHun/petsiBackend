import { ApiProperty } from '@nestjs/swagger';
import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { InventoryItemPackageDto } from '../dto/inventory-item-package/inventory-item-package.dto';

export type InventoryItemPackageEntity = EntityBase<
    InventoryItemPackage,
    InventoryItemPackageDto
>;

/**
 * The type of packaging an {@link InventoryItem} is counted in when when mapping to an {@link InventoryAreaItem}
 * - example: "box", "bag", "ea", "can"
 */
@Entity()
@Unique(['name'])
export class InventoryItemPackage {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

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
