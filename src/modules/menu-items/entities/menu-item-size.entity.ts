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
import { MenuItemSizeDto } from '../dto/menu-item-size/menu-item-size.dto';

export type MenuItemSizeEntity = EntityBase<
    MenuItemSize,
    MenuItemSizeDto,
    MenuItemSizeDto
>;

/**
 * - All items except pie are size "regular"
 * - Pies can be size "cutie"(3"), "small"(5"), "medium"(8"), "large"(10")
 */
@Entity()
@Unique(['businessId', 'name'])
export class MenuItemSize {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this size belongs to. Set on create and never changed.
     * Restrict: a business that still has sizes can't be deleted.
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

    /**
     * By default, can be "regular", "cutie", "small", "medium", "large"
     */
    @ApiProperty({
        example: 'medium',
        description: 'The naming identifier of the size.',
    })
    @Column()
    name: string;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
