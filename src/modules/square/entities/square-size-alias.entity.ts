import {
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    Unique,
    UpdateDateColumn,
} from 'typeorm';
import { SquareConnection } from './square-connection.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';

/**
 * Per connection: the Petsi size a Square variation name means. One row per
 * distinct `normalizeSquareName(variation name)`; `menuItemSizeId` is
 * auto-matched on insert only and is otherwise the user's choice.
 */
@Entity()
@Unique(['connectionId', 'squareVariationName'])
export class SquareSizeAlias {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    connectionId: number;

    @ManyToOne(() => SquareConnection, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'connectionId' })
    connection?: SquareConnection;

    /** Stored normalized (`normalizeSquareName`). */
    @Column()
    squareVariationName: string;

    @Column({ type: 'int', nullable: true })
    menuItemSizeId: number | null;

    @ManyToOne(() => MenuItemSize, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'menuItemSizeId' })
    menuItemSize?: MenuItemSize | null;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
