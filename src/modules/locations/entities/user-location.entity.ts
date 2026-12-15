import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    Entity,
    JoinTable,
    ManyToMany,
    ManyToOne,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { roleExample } from '../../../common/swagger/examples/roles/role.example';
import { userExample } from '../../../common/swagger/examples/users/user.example';
import { Role } from '../../roles/entities/role.entity';
import { User } from '../../users/entities/user.entities';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { UserLocationDto } from '../dto/user-location.dto';

export type UserLocationEntity = EntityBase<UserLocation, UserLocationDto>;

/**
 * Assigns a {@link User} to a {@link Location} with the set of {@link Role}s
 * they hold specifically at that location — a user's roles at one location
 * are independent of their roles at another. The owner (`User.isOwner`)
 * has access to every location without needing an assignment row here.
 * Users and roles are global, so one user can hold assignments at locations
 * in either business.
 */
@Entity()
export class UserLocation {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the entity',
    })
    @PrimaryGeneratedColumn()
    id: number;

    /**
     * The Location this assignment grants access to. A scalar column (not a
     * relation) so location filtering never needs a join.
     */
    @ApiProperty({
        example: 1,
        description: 'The Location this assignment grants access to',
    })
    @Column()
    locationId: number;

    @ApiProperty({
        example: userExample(new Set<string>(), true),
        description: 'The user this assignment is for',
        type: () => User,
    })
    @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
    user: User;

    @ApiProperty({
        example: [roleExample(new Set<string>(), true)],
        description: 'Roles the user holds at this location',
        type: () => Role,
        isArray: true,
    })
    @ManyToMany(() => Role, (role) => role.userLocations)
    @JoinTable()
    roles: Role[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
