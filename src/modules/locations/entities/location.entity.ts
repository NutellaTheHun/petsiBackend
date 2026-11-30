import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { Business } from '../../businesses/entities/business.entity';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { LocationDto } from '../dto/location.dto';

export type LocationEntity = EntityBase<Location, LocationDto, LocationDto>;

/**
 * A physical site belonging to exactly one {@link Business}, permanently.
 * Operational data (orders, inventory counts, etc.) is scoped to a specific
 * Location and takes its business from it.
 */
@Entity()
export class Location {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this Location belongs to. Set on create and never changed.
     * Restrict: a business that still has locations can't be deleted.
     */
    @ManyToOne(() => Business, { onDelete: 'RESTRICT', nullable: false })
    @JoinColumn({ name: 'businessId' })
    business?: Business;

    /**
     * Scalar FK for `business`.
     */
    @ApiProperty({
        example: 1,
        description: 'The Business this location belongs to',
    })
    @Column()
    businessId: number;

    @ApiProperty({ example: 'Downtown', description: 'Name of the location' })
    @Column()
    name: string;

    @ApiPropertyOptional({
        description: 'Street address of the location.',
        example: '1 Broken Dreams Blvd',
        nullable: true,
        type: 'string',
    })
    @Column({ nullable: true, type: 'varchar' })
    address: string | null;

    @ApiPropertyOptional({
        description: 'Contact phone number for the location.',
        example: '555-420-6969',
        nullable: true,
        type: 'string',
    })
    @Column({ nullable: true, type: 'varchar' })
    phoneNumber: string | null;

    @ApiPropertyOptional({
        description: 'Contact email for the location.',
        example: 'downtown@petsi.com',
        nullable: true,
        type: 'string',
        format: 'email',
    })
    @Column({ nullable: true, type: 'varchar' })
    email: string | null;

    @ApiProperty({
        example: '2025-06-06T19:22:07.102Z',
        description: 'Date the location was created',
    })
    @CreateDateColumn()
    createdAt: Date;

    @ApiProperty({
        example: '2025-06-06T19:22:07.102Z',
        description: 'Date the location was last modified',
    })
    @UpdateDateColumn()
    updatedAt: Date;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
