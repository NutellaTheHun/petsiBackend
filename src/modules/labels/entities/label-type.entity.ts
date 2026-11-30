import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { Business } from '../../businesses/entities/business.entity';
import { LabelTypeDto } from '../dto/label-type/label-type.dto';

export type LabelTypeEntity = EntityBase<LabelType, LabelTypeDto, LabelTypeDto>;
/**
 * Specifies the size of a {@link Label} with a name.
 * - Example: a 4"x2" label for wholesale, or a 2"x1" cutie label, or a 4"x6" pot pie sticker.
 */
@Entity()
@Unique(['businessId', 'name'])
export class LabelType {
    @ApiProperty({
        description: 'The unique identifier of the entity',
        example: 1,
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this label type belongs to. Set on create and never changed.
     * Restrict: a business that still has label types can't be deleted.
     */
    @ManyToOne(() => Business, { onDelete: 'RESTRICT', nullable: false })
    @JoinColumn({ name: 'businessId' })
    business?: Business;

    /**
     * Scalar FK for `business`.
     */
    @ApiProperty({
        example: 1,
        description: 'The Business this entity belongs to',
    })
    @Column()
    businessId: number;

    @ApiProperty({ description: 'Name of the label type', example: '4x2' })
    @Column()
    name: string;

    /**
     * In hundreths of an inch.
     * 400(labelLength)x200
     */
    @ApiProperty({
        description: 'Length of the label in hundreths of an inch',
        example: 400,
    })
    @Column()
    length: number;

    /**
     * In hundreths of an inch.
     * 400x200(labelWidth)
     */
    @ApiProperty({
        description: 'Width of the label in hundreths of an inch',
        example: 200,
    })
    @Column()
    width: number;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
