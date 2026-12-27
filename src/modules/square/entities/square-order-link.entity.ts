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
import { SquareLocationLink } from './square-location-link.entity';
import { Order } from '../../orders/entities/order.entity';

export const SQUARE_ORDER_LINK_STATUSES = ['linked', 'detached'] as const;

export type SquareOrderLinkStatus = (typeof SQUARE_ORDER_LINK_STATUSES)[number];

/** Square line uid → the Petsi `OrderMenuItem` ids ingest created for it. */
export type SquareOrderLineMap = Record<string, number[]>;

/**
 * One row per imported Square order: the dedupe key, the stale-version check,
 * and (through `lineMap`) which of the Petsi order's lines are Square-derived.
 * Lines missing from `lineMap` were added by staff and ingest never touches
 * them. Skipped orders (out of scope, `DRAFT`, disabled location) get no row.
 *
 * `convertedFromPickup` and `destinationAddress` freeze the location link's
 * pickup rule at first import: later versions are mapped with these values,
 * not the link's current ones, until Square switches PICKUP ↔ DELIVERY.
 */
@Entity()
@Unique(['connectionId', 'squareOrderId'])
export class SquareOrderLink {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    connectionId: number;

    @ManyToOne(() => SquareConnection, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'connectionId' })
    connection?: SquareConnection;

    @Column()
    squareOrderId: string;

    /** The last ingested Square order version (a bigint, read as a string). */
    @Column({ type: 'bigint' })
    squareVersion: string;

    /**
     * The Square location the order came from. Location links are deleted
     * only with their connection, which remove refuses while an order link
     * still has an order.
     */
    @Column()
    locationLinkId: number;

    @ManyToOne(() => SquareLocationLink, {
        nullable: false,
        onDelete: 'RESTRICT',
    })
    @JoinColumn({ name: 'locationLinkId' })
    locationLink?: SquareLocationLink;

    /** A Square PICKUP imported as a Petsi delivery (`deliver_to_spot`). */
    @Column({ default: false })
    convertedFromPickup: boolean;

    /** The delivery address a converted pickup was imported with. */
    @Column({ type: 'text', nullable: true })
    destinationAddress: string | null;

    @Column({ type: 'int', nullable: true })
    orderId: number | null;

    @ManyToOne(() => Order, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'orderId' })
    order?: Order | null;

    @Column({
        type: 'enum',
        enum: SQUARE_ORDER_LINK_STATUSES,
        enumName: 'square_order_link_status',
        default: 'linked',
    })
    status: SquareOrderLinkStatus;

    @Column({ type: 'jsonb', default: {} })
    lineMap: SquareOrderLineMap;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
