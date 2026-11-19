import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import { UserBuilder } from '../builders/user.builder';
import { User } from '../entities/user.entities';

@Injectable()
export class UserTestUtil {
    constructor(
        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
        private readonly userBuilder: UserBuilder,
    ) {}

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.
    // Usernames are globally unique, so always pass a unique prefix.

    public async seedUsers(P: string = ''): Promise<{ users: User[] }> {
        const names = ['user-a', 'user-b', 'user-c', 'user-d', 'user-e'];
        const users: User[] = [];
        for (let i = 0; i < names.length; i++) {
            const entityName = P ? `${P}-${names[i]}` : names[i];
            const entity = await this.userBuilder
                .reset()
                .email(`${entityName}@example.com`)
                .password(`password${i}`)
                .name(entityName)
                .build();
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
     * "Last owner" counts owners across the whole app, and the shared test DB
     * holds owners from the seed and other specs. This clears `isOwner` on
     * every owner outside `keepIds` and returns a function that restores
     * them; call it in `afterAll`/`afterEach` so the outside owners come
     * back even when a test fails.
     */
    public async suspendOtherOwners(
        keepIds: number[],
    ): Promise<() => Promise<void>> {
        const others = await this.userRepo.find({
            where: { isOwner: true, id: Not(In(keepIds)) },
            select: { id: true },
        });
        const ids = others.map((u) => u.id);
        if (ids.length > 0) {
            await this.userRepo.update(ids, { isOwner: false });
        }
        return async () => {
            if (ids.length > 0) {
                await this.userRepo.update(ids, { isOwner: true });
            }
        };
    }
}
