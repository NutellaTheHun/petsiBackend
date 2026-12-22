import { ApiProperty } from '@nestjs/swagger';
import {
    Column,
    CreateDateColumn,
    Entity,
    JoinTable,
    ManyToMany,
    PrimaryGeneratedColumn,
    Unique,
    UpdateDateColumn,
} from 'typeorm';
import { EntityBase } from '../../../common/base/entity.base';
import { EntityVersionColumn } from '../../../common/base/entity-version';
import { roleExample } from '../../../common/swagger/examples/roles/role.example';
import { Role } from '../../roles/entities/role.entity';
import { UserDto } from '../dto/user.dto';

export type UserEntity = EntityBase<User, UserDto>;

/**
 * A set of credentials to control access to features such as order management, recipe costing, and inventory management.
 *
 * A user holds a flat set of {@link Role}s (`roles`), replaced as a whole by the
 * user's own `POST`/`PUT` (`roleIds`). The username is unique across the app.
 */
@Entity({ name: 'app_users' })
@Unique(['name'])
export class User {
    @ApiProperty({
        example: 1,
        description: 'The unique identifier of the user',
    })
    @PrimaryGeneratedColumn()
    id: number;

    @ApiProperty({
        example: false,
        description:
            'Marks the owner: passes every role-gated route whatever roles the user holds',
    })
    @Column({ default: false })
    isOwner: boolean;

    @ApiProperty({
        example: '2025-06-05T23:00:17.814Z',
        description: 'date the user was created',
    })
    @CreateDateColumn()
    createdAt: Date;

    @ApiProperty({
        example: '2025-06-05T23:00:17.814Z',
        description: 'date the user was most recently updated',
    })
    @UpdateDateColumn()
    updatedAt: Date;

    @ApiProperty({ example: 'johndoe', description: 'Username of the user' })
    @Column()
    name: string;

    @ApiProperty({
        example: '1234abc',
        description:
            'Only used when creating or updating a user, not returned in responses',
        type: 'string',
    })
    @Column()
    password: string;

    @ApiProperty({
        example: 'john@example.com',
        description: 'Email address',
        type: 'string',
        format: 'email',
        nullable: true,
    })
    @Column({ nullable: true, type: 'varchar' })
    email: string | null = null;

    /**
     * The user's flat role set. Eager, so every `find*` load carries it;
     * `UserService.findAll` (a query builder, which skips eager relations)
     * loads it separately.
     */
    @ApiProperty({
        example: [roleExample(new Set<string>(), true)],
        description: 'The roles the user holds',
        type: () => Role,
        isArray: true,
    })
    @ManyToMany(() => Role, { eager: true })
    @JoinTable({ name: 'app_user_roles' })
    roles: Role[];

    /** Optimistic version (`ServiceBase` compare-and-set). */
    @EntityVersionColumn()
    version: number;
}
