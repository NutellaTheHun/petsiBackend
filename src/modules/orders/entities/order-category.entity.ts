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
import { orderExample } from '../../../common/swagger/examples/orders/order.example';
import { OrderCategoryDto } from '../dto/order-category/order-category.dto';
import { Order } from './order.entity';

export type OrderCategoryEntity = EntityBase<OrderCategory, OrderCategoryDto>;

/**
 * A category of {@link Order} for filtering/organization such as: "square", "wholesale", "retail", "farmers market", "special", ect.
 */
@Entity()
@Unique(['name'])
export class OrderCategory {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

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
