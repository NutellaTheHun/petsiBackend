import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    CreateDateColumn,
    Entity,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { BusinessDto } from '../dto/business.dto';

export type BusinessEntity = EntityBase<Business, BusinessDto, BusinessDto>;

/**
 * A shop the owner runs (e.g. Petsi Pies, the Cake Shop). Groups locations and
 * partitions catalog data. Every foreign key to Business is non-null with
 * `onDelete: 'RESTRICT'`, and there is no delete endpoint.
 */
@Entity()
export class Business {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    @ApiProperty({
        example: 'Petsi Pies',
        description: 'Unique name of the business',
    })
    @Column({ unique: true })
    name: string;

    @ApiProperty({
        example: '2025-06-06T19:22:07.102Z',
        description: 'Date the business was created',
    })
    @CreateDateColumn()
    createdAt: Date;

    @ApiProperty({
        example: '2025-06-06T19:22:07.102Z',
        description: 'Date the business was last modified',
    })
    @UpdateDateColumn()
    updatedAt: Date;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
