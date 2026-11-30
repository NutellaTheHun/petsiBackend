import { ApiProperty } from '@nestjs/swagger';
import {
    AfterLoad,
    Column,
    Entity,
    ManyToOne,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { DynamicPropertyConfigDto } from '../dto/dynamic-property-config/dynamic-property-config.dto';

export type DynamicPropertyConfigEntity = EntityBase<
    DynamicPropertyConfig,
    DynamicPropertyConfigDto,
    DynamicPropertyConfigDto
>;

export enum HolderEntityType {
    MenuItem = 'menuItem',
}

export enum ValueType {
    EntityReference = 'entityReference',
    Filepath = 'filepath',
}

export type FieldRenderType = 'entity-select' | 'file-upload';

export function deriveFieldRenderType(valueType: ValueType): FieldRenderType {
    return valueType === ValueType.EntityReference
        ? 'entity-select'
        : 'file-upload';
}

@Unique(['holderEntityType', 'propertyName'])
@Entity()
export class DynamicPropertyConfig {
    @ApiProperty({ example: 1 })
    @PrimaryGeneratedColumn()
    id: number;

    @ApiProperty({ enum: HolderEntityType })
    @Column({ type: 'enum', enum: HolderEntityType })
    holderEntityType: HolderEntityType;

    @ApiProperty({ type: () => MenuItemCategory, nullable: true })
    @ManyToOne(() => MenuItemCategory, {
        nullable: true,
        onDelete: 'SET NULL',
        eager: true,
    })
    holderCategory: MenuItemCategory | null = null;

    @ApiProperty()
    @Column()
    propertyName: string;

    @ApiProperty({ enum: ValueType })
    @Column({ type: 'enum', enum: ValueType })
    valueType: ValueType;

    @ApiProperty({ nullable: true })
    @Column({ type: 'varchar', nullable: true })
    valueEntityType: string | null = null;

    @ApiProperty({ type: () => MenuItemCategory, nullable: true })
    @ManyToOne(() => MenuItemCategory, {
        nullable: true,
        onDelete: 'SET NULL',
        eager: true,
    })
    valueEntityCategory: MenuItemCategory | null = null;

    @ApiProperty({ enum: ['entity-select', 'file-upload'] })
    fieldRenderType: FieldRenderType;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;

    @AfterLoad()
    computeFieldRenderType(): void {
        this.fieldRenderType = deriveFieldRenderType(this.valueType);
    }
}
