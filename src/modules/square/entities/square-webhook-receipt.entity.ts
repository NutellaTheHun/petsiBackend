import {
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryColumn,
} from 'typeorm';
import { SquareConnection } from './square-connection.entity';

/**
 * One row per Square webhook event Petsi has processed, keyed by Square's
 * `event_id` (unique across sellers). Square delivers at least once, so a
 * repeated delivery finds its row and is acknowledged without a second write.
 * Events dropped before processing (unknown merchant or a connection that isn't connected) get no row.
 */
@Entity()
export class SquareWebhookReceipt {
    @PrimaryColumn()
    eventId: string;

    @Column()
    connectionId: number;

    @ManyToOne(() => SquareConnection, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'connectionId' })
    connection?: SquareConnection;

    @Column()
    type: string;

    @CreateDateColumn({ type: 'timestamptz' })
    receivedAt: Date;
}
