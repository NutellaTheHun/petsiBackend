import {
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { Business } from '../../businesses/entities/business.entity';
import { OrderCategory } from '../../orders/entities/order-category.entity';

export const SQUARE_CONNECTION_STATUSES = [
    'connected',
    'needs_reauth',
    'disconnected',
] as const;

export type SquareConnectionStatus =
    (typeof SQUARE_CONNECTION_STATUSES)[number];

/**
 * A business's OAuth link to one Square seller. At most one per business, and
 * a Square merchant can belong to only one connection (webhooks are routed by
 * merchant id). `merchantId` never changes on a row once set.
 *
 * Never returned from an endpoint: the tokens must not reach any response,
 * DTO, log or revision snapshot. Map to `SquareConnectionDto` instead.
 */
@Entity()
export class SquareConnection {
    @PrimaryGeneratedColumn()
    id: number;

    /** Set on create and never changed. At most one connection per business. */
    @Column({ unique: true })
    businessId: number;

    @ManyToOne(() => Business, { nullable: false, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'businessId' })
    business?: Business;

    /**
     * Interim and not unique: the link tables are still keyed by tenant and
     * read it from the connection. Dropped when they key by connection.
     */
    @Column()
    tenantId: number;

    @Column({ unique: true })
    merchantId: string;

    @Column({ type: 'varchar', nullable: true })
    businessName: string | null;

    /** Encrypted by `SquareTokenCryptoService`; null once disconnected. */
    @Column({ type: 'text', nullable: true })
    accessToken: string | null;

    @Column({ type: 'timestamptz', nullable: true })
    accessTokenExpiresAt: Date | null;

    /** Encrypted by `SquareTokenCryptoService`; null once disconnected. */
    @Column({ type: 'text', nullable: true })
    refreshToken: string | null;

    @Column({ type: 'text', array: true, default: '{}' })
    scopes: string[];

    @Column({
        type: 'enum',
        enum: SQUARE_CONNECTION_STATUSES,
        enumName: 'square_connection_status',
    })
    status: SquareConnectionStatus;

    /**
     * The `latestTime` cursor from the last `catalog.search`, kept as Square's
     * RFC 3339 string so it round-trips exactly as the next `beginTime`.
     */
    @Column({ type: 'varchar', nullable: true })
    catalogSyncedAt: string | null;

    @Column({ type: 'int', nullable: true })
    defaultOrderCategoryId: number | null;

    @ManyToOne(() => OrderCategory, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'defaultOrderCategoryId' })
    defaultOrderCategory?: OrderCategory | null;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
