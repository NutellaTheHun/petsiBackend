import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinColumn,
    OneToOne,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { Order } from './order.entity';

@Entity()
export class RecurringOrderSchedule {
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Location this schedule belongs to. Denormalized scalar column (not a
     * relation) so location filtering never needs a join. Its business is the
     * location's business.
     */
    @ApiProperty({
        example: 1,
        description: 'The Location this entity belongs to',
    })
    @Column()
    locationId: number;

    @ApiProperty({
        example: 1,
        description:
            'The unique identifier of the order that this schedule is for',
        type: () => Order,
    })
    @OneToOne(() => Order, (order) => order.recurrenceSchedule, {
        onDelete: 'CASCADE',
    })
    @JoinColumn()
    order: Order;

    @ApiProperty({
        example:
            'DTSTART:20120201T093000Z\nRRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR;UNTIL=2025-01-01;TZID=America/New_York;',
        description: 'The rrule string for the schedule',
    })
    @Column({ type: 'varchar' })
    rrule: string;

    @ApiProperty({
        example: '2026-03-17T15:58:22.212Z',
        description:
            'The start date of the schedule, maps to DTSTART in the rrule string',
    })
    @Column()
    startDate: Date;

    @ApiProperty({
        example: '2026-03-17T15:58:22.212Z',
        description:
            'The end date of the schedule, maps to UNTIL in the rrule string',
        nullable: true,
    })
    @Column({ type: 'timestamptz', nullable: true })
    endDate?: Date | null;

    @ApiProperty({
        example: 'America/New_York',
        description:
            'The timezone of the schedule, maps to TZID in the rrule string, defaults to America/New_York',
    })
    @Column({ nullable: true, default: 'America/New_York' })
    timezone: string;
}
