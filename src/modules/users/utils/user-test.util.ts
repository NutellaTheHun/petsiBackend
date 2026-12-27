import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { hashPassword } from '../../auth/utils/hash';
import { Role } from '../../roles/entities/role.entity';
import { ROLE_ADMIN } from '../../roles/utils/constants';
import { User } from '../entities/user.entities';

@Injectable()
export class UserTestUtil {
    constructor(
        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
        @InjectRepository(Role)
        private readonly roleRepo: Repository<Role>,
    ) {}

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.
    // Usernames are globally unique, so always pass a unique prefix.

    public async seedUsers(P: string = ''): Promise<{ users: User[] }> {
        const names = ['user-a', 'user-b', 'user-c', 'user-d', 'user-e'];
        const users: User[] = [];
        for (let i = 0; i < names.length; i++) {
            const entityName = P ? `${P}-${names[i]}` : names[i];
            const entity = this.userRepo.create({
                email: `${entityName}@example.com`,
                password: await hashPassword(`password${i}`),
                name: entityName,
            });
            users.push(await this.userRepo.save(entity));
        }
        return { users };
    }

    public async deleteUsers(users: Pick<User, 'id'>[]): Promise<void> {
        if (users.length > 0) {
            await this.userRepo.delete(users.map((u) => u.id));
        }
    }

    /**
     * The global `admin` role row, created if the shared test DB lacks it.
     * Never delete it: the seed and other specs use it.
     */
    public async ensureAdminRole(): Promise<Role> {
        const found = await this.roleRepo.findOne({
            where: { name: ROLE_ADMIN },
        });
        return found ?? (await this.roleRepo.save({ name: ROLE_ADMIN }));
    }
}
