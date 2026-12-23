import { ApiProperty } from '@nestjs/swagger';
import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { MenuItemSizeDto } from '../dto/menu-item-size/menu-item-size.dto';

export type MenuItemSizeEntity = EntityBase<MenuItemSize, MenuItemSizeDto>;

/**
 * - All items except pie are size "regular"
 * - Pies can be size "cutie"(3"), "small"(5"), "medium"(8"), "large"(10")
 */
@Entity()
@Unique(['name'])
export class MenuItemSize {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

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
