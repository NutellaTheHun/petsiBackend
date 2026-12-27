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
import { menuItemExample } from '../../../common/swagger/examples/menu-items/menu-item.example';
import { MenuItemCategoryDto } from '../dto/menu-item-category/menu-item-category.dto';
import { MenuItem } from './menu-item.entity';

export type MenuItemCategoryEntity = EntityBase<
    MenuItemCategory,
    MenuItemCategoryDto
>;

/**
 * Product categories such as "Pie", "Pastry", "Merchandise", "Boxed Pastry"
 */
@Entity()
@Unique(['name'])
export class MenuItemCategory {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    @ApiProperty({ example: 'Pastry', description: 'Name of the category' })
    @Column()
    name: string;

    /**
     * A list of {@link MenuItem} with who's {@link MenuItemCategory} property are set to this instance.
     */
    @ApiProperty({
        example: [menuItemExample(new Set<string>(), true)],
        description: 'MenuItems that are under the category instance',
        type: () => MenuItem,
        isArray: true,
    })
    @OneToMany(() => MenuItem, (item) => item.category)
    menuItems: MenuItem[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
