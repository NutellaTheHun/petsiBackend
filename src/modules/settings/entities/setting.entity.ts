import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    CreateDateColumn,
    Entity,
    Index,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { SettingDto } from '../dto/setting.dto';

export type SettingEntity = EntityBase<Setting, SettingDto>;

export enum SettingValueType {
    String = 'string',
    Number = 'number',
    Boolean = 'boolean',
    Json = 'json',
}

/**
 * One named configuration value. The rows are a fixed set: one per key in
 * `SETTING_KEY_REGISTRY`, created at bootstrap by
 * `SettingsService.ensureGlobalDefaults`. Admins edit values; the API never
 * creates or removes a row.
 */
@Entity()
@Index('UQ_setting_name', ['name'], { unique: true })
export class Setting {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The setting key, one of `SETTING_KEY_REGISTRY`. Never changes.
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
