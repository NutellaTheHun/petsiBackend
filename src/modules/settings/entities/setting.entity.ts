import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { Business } from '../../businesses/entities/business.entity';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { SettingDto } from '../dto/setting.dto';

export type SettingEntity = EntityBase<Setting, SettingDto, SettingDto>;

export enum SettingValueType {
    String = 'string',
    Number = 'number',
    Boolean = 'boolean',
    Json = 'json',
}

/**
 * A single named configuration value: either the global default
 * (`businessId: null`) or an override of that same `name` for one Business.
 * Effective values resolve location → business → business override, falling
 * back to the global default (`SettingsService`). Because Postgres treats
 * every NULL as distinct, a plain unique constraint on (businessId, name)
 * would let duplicate global defaults through, so two partial unique indexes
 * are used instead: `name` where `businessId` is null, and
 * `(businessId, name)` where it isn't.
 */
@Entity()
@Index('UQ_setting_global_name', ['name'], {
    unique: true,
    where: '"businessId" IS NULL',
})
@Index('UQ_setting_business_name', ['businessId', 'name'], {
    unique: true,
    where: '"businessId" IS NOT NULL',
})
export class Setting {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Business this row overrides for; null for the global default. Set
     * on create and never changed. Restrict: a business that still has
     * overrides can't be deleted.
     */
    @ManyToOne(() => Business, { onDelete: 'RESTRICT', nullable: true })
    @JoinColumn({ name: 'businessId' })
    business?: Business | null;

    /**
     * Scalar FK for `business`.
     */
    @ApiProperty({
        example: 1,
        description:
            'The Business this setting overrides, or null for the global default',
        nullable: true,
        type: Number,
    })
    @Column({ type: 'int', nullable: true })
    businessId: number | null;

    /**
     * The setting key, validated at write time against the backend
     * `SettingKey` registry.
     */
    @ApiProperty({ example: 'taxRate', description: 'The setting key' })
    @Column()
    name: string;

    @ApiProperty({
        enum: SettingValueType,
        description: 'The declared type of `value`',
    })
    @Column({ type: 'enum', enum: SettingValueType })
    valueType: SettingValueType;

    /**
     * Always stored as text; serialized/deserialized per `valueType` by
     * `serializeSettingValue`/`deserializeSettingValue`. Never parse this
     * column directly outside those helpers.
     */
    @ApiProperty({
        example: '0.08',
        description: 'The raw stored value, serialized per valueType',
    })
    @Column({ type: 'text' })
    value: string;

    @ApiProperty()
    @CreateDateColumn()
    createdAt: Date;

    @ApiProperty()
    @UpdateDateColumn()
    updatedAt: Date;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
