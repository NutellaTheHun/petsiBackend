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

/**
 * One row per Square `CATEGORY`. The catalog sync writes `squareName`;
 * `enabled` is the user's choice, and sets the starting `enabled` of new
 * variation links in the category.
 */
@Entity()
@Unique(['connectionId', 'squareCategoryId'])
export class SquareCategoryLink {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    connectionId: number;

    @ManyToOne(() => SquareConnection, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'connectionId' })
    connection?: SquareConnection;

    @Column()
    squareCategoryId: string;

    @Column()
    squareName: string;

    @Column({ default: true })
    enabled: boolean;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
