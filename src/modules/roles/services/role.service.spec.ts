import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { RoleDto } from '../dto/role.dto';
import { Role } from '../entities/role.entity';
import { roleToDto } from '../utils/entity-transformers/role.dto.transformer';
import { RoleTestUtil } from '../utils/role-test.util';
import { getRoleTestingModule } from '../utils/role-testing-module';
import { RoleService } from './role.service';

const P = `t${Date.now()}`;

describe('Role Service', () => {
    let roleTestingUtil: RoleTestUtil;
    let roleService: RoleService;
    let testCtx: DatabaseTestContext;
    let roleRepo: Repository<Role>;

    let roles: Role[];

    beforeAll(async () => {
        const module: TestingModule = await getRoleTestingModule();
        roleTestingUtil = module.get<RoleTestUtil>(RoleTestUtil);
        roleService = module.get<RoleService>(RoleService);
        roleRepo = module.get(getRepositoryToken(Role));

        ({ roles } = await roleTestingUtil.seedRoles(P));
    });

    afterAll(async () => {
        await roleRepo.delete(roles.map((r) => r.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('role lifecycle (versioned full PUT)', () => {
        let role: Role;

        it('creates the role at version 1', async () => {
            role = await roleService.create(
                plainToInstance(RoleDto, { name: `${P}-role-create` }),
            );
            expect(role.id).toBeDefined();
            expect(role.name).toEqual(`${P}-role-create`);
            expect(role.version).toBe(1);
        });

        it('updates with the current version and returns the next one', async () => {
            const updated = await roleService.update(
                role.id,
                roleToDto(role, { name: `${P}-role-updated` }),
            );
            expect(updated.version).toBe(2);
            const result = await roleRepo.findOneOrFail({
                where: { id: role.id },
            });
            expect(result.name).toEqual(`${P}-role-updated`);
            expect(result.version).toBe(2);
            role = result;
        });

        it('a stale version is VERSION_CONFLICT and leaves the role untouched', async () => {
            await expect(
                roleService.update(
                    role.id,
                    roleToDto(role, { name: `${P}-role-stale`, version: 1 }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await roleRepo.findOneOrFail({
                where: { id: role.id },
            });
            expect(after.name).toEqual(`${P}-role-updated`);
            expect(after.version).toBe(2);
        });

        it('should remove role', async () => {
            const deleteResult = await roleService.remove(role.id);
            expect(deleteResult).toBe(true);
            await expect(roleService.findOne(role.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded role in findAll results', async () => {
        // Roles are global, so start the page just before this file's rows.
        const result = await roleService.findAll({
            cursor: String(roles[0].id - 1),
        });
        const found = result.items.find((r) => r.id === roles[0].id);
        expect(found).toBeDefined();
    });

    it('should find one role with relations', async () => {
        const result = await roleService.findOne(roles[0].id, [
            'userLocations',
        ]);
        expect(result.id).toEqual(roles[0].id);
        expect(Array.isArray(result.userLocations)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(roleService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('global roles', () => {
        it('rejects a duplicate role name', async () => {
            await expect(
                roleService.create(
                    plainToInstance(RoleDto, { name: roles[0].name }),
                ),
            ).rejects.toThrow(ValidationException);
            expect(await roleRepo.countBy({ name: roles[0].name })).toBe(1);
        });
    });
});
