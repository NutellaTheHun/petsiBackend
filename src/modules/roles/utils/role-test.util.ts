import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from '../entities/role.entity';

@Injectable()
export class RoleTestUtil {
    constructor(
        @InjectRepository(Role)
        private readonly roleRepo: Repository<Role>,
    ) {}

    // ─── Atomic-prefix seed methods ─────────────────────────────────────────────
    // These do not register cleanup — callers are responsible for deleting by ID.
    // Role names are globally unique, so always pass a unique prefix.

    public async seedRoles(P: string = ''): Promise<{ roles: Role[] }> {
        const names = ['role-a', 'role-b', 'role-c'];
        const roles: Role[] = [];
        for (const name of names) {
            const entityName = P ? `${P}-${name}` : name;
            const entity = this.roleRepo.create({ name: entityName });
            roles.push(await this.roleRepo.save(entity));
        }
        return { roles };
    }

    public async deleteRoles(roles: Pick<Role, 'id'>[]): Promise<void> {
        if (roles.length > 0) {
            await this.roleRepo.delete(roles.map((r) => r.id));
        }
    }
}
