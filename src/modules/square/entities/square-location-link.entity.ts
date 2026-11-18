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
import { Location } from '../../locations/entities/location.entity';

/**
 * What ingest does with a Square PICKUP at this location: `as_is` imports it
 * as a pickup; `deliver_to_spot` turns it into a Petsi delivery to the
 * link's destination (`deliveryAddressOverride ?? squareAddress`).
 */
export const SQUARE_PICKUP_HANDLINGS = ['as_is', 'deliver_to_spot'] as const;

export type SquarePickupHandling = (typeof SQUARE_PICKUP_HANDLINGS)[number];

/**
 * One row per Square location the connection's seller has. The location sync
 * writes the Square-side fields (`squareName`, `squareStatus`, `timezone`,
 * `squareAddress`); `enabled`, `locationId`, `pickupHandling` and
 * `deliveryAddressOverride` are the user's choices and a sync never
 * overwrites them. Several links may map to the same Petsi location.
 */
@Entity()
@Unique(['connectionId', 'squareLocationId'])
export class SquareLocationLink {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    connectionId: number;

    @ManyToOne(() => SquareConnection, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'connectionId' })
    connection?: SquareConnection;

    @Column()
    squareLocationId: string;

    @Column()
    squareName: string;

    /** Square's `ACTIVE` / `INACTIVE`. */
    @Column({ type: 'varchar', nullable: true })
    squareStatus: string | null;

    /** IANA timezone; decides an order's local fulfillment day. */
    @Column({ type: 'varchar', nullable: true })
    timezone: string | null;

    /** The Square location's address, joined like an order's (`joinAddress`). */
    @Column({ type: 'varchar', nullable: true })
    squareAddress: string | null;

    @Column({
        type: 'enum',
        enum: SQUARE_PICKUP_HANDLINGS,
        enumName: 'square_pickup_handling',
        default: 'as_is',
    })
    pickupHandling: SquarePickupHandling;

    /** Replaces `squareAddress` as the `deliver_to_spot` destination. */
    @Column({ type: 'text', nullable: true })
    deliveryAddressOverride: string | null;

    /** Only enabled, mapped links feed orders into Petsi. */
    @Column({ default: false })
    enabled: boolean;

    @Column({ type: 'int', nullable: true })
    locationId: number | null;

    @ManyToOne(() => Location, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'locationId' })
    location?: Location | null;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
