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
import { orderExample } from '../../../common/swagger/examples/orders/order.example';
import { OrderCategoryDto } from '../dto/order-category/order-category.dto';
import { Order } from './order.entity';

export type OrderCategoryEntity = EntityBase<
    OrderCategory,
    OrderCategoryDto,
    OrderCategoryDto
>;

/**
 * A category of {@link Order} for filtering/organization such as: "square", "wholesale", "retail", "farmers market", "special", ect.
 */
@Entity()
@Unique(['businessId', 'name'])
export class OrderCategory {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this category belongs to. Set on create and never changed.
     * Restrict: a business that still has order categories can't be deleted.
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

    @ApiProperty({ example: 'wholesale', description: 'Name of the category.' })
    @Column()
    name: string;

    /**
     * List of {@link Order} falling under the type.
     */
    @ApiProperty({
        example: [orderExample(new Set<string>(), true)],
        description: 'Orders under the category',
        type: () => Order,
        isArray: true,
    })
    @OneToMany(() => Order, (order) => order.category)
    orders: Order[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
