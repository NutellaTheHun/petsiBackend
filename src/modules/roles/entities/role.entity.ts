import { ApiProperty } from '@nestjs/swagger';
import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { RoleDto } from '../dto/role.dto';

export type RoleEntity = EntityBase<Role, RoleDto>;

/**
 * A position within a buisness to controll access to certain entities/endpoints, held by users as a flat set (`User.roles`).
 *
 * Per buisness logic, "staff" only need to access order management information,
 *
 * While "Management" can access Order-Management as well as recipe costing and inventory management.
 *
 * The name is unique across the app.
 */
@Entity()
@Unique(['name'])
export class Role {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    @ApiProperty({ example: 'Staff', description: 'Name of the role' })
    @Column()
    name: string;

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
