import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { isPassHashMatch } from '../../auth/utils/hash';
import { User } from '../../users/entities/user.entities';
import { getUserTestingModule } from '../../users/utils/user-testing-module';
import { ensureSeedUser } from './seed-user.util';

const P = `t${Date.now()}`;

describe('ensureSeedUser', () => {
    let userRepo: Repository<User>;
    let testCtx: DatabaseTestContext;

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        userRepo = module.get(getRepositoryToken(User));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    const track = (user: User) =>
        testCtx.addCleanupFunction(async () => {
            await userRepo.delete(user.id);
        });

    it('creates a missing user with a hashed password', async () => {
        const user = await ensureSeedUser(userRepo, `${P}-new`, 'secret');
        track(user);

        const stored = await userRepo.findOneByOrFail({ id: user.id });
        expect(stored.password).not.toBe('secret');
        expect(await isPassHashMatch('secret', stored.password)).toBe(true);
    });

    it('leaves an already hashed password unchanged', async () => {
        const user = await ensureSeedUser(userRepo, `${P}-again`, 'secret');
        track(user);
        const { password: firstHash } = await userRepo.findOneByOrFail({
            id: user.id,
        });

        const again = await ensureSeedUser(userRepo, `${P}-again`, 'secret');

        expect(again.id).toBe(user.id);
        const stored = await userRepo.findOneByOrFail({ id: user.id });
        expect(stored.password).toBe(firstHash);
    });

    it('repairs a user stored with a plaintext password', async () => {
        const plain = await userRepo.save({
            name: `${P}-plain`,
            password: 'secret',
        });
        track(plain);

        const repaired = await ensureSeedUser(userRepo, `${P}-plain`, 'secret');

        expect(repaired.id).toBe(plain.id);
        const stored = await userRepo.findOneByOrFail({ id: plain.id });
        expect(stored.password).not.toBe('secret');
        expect(await isPassHashMatch('secret', stored.password)).toBe(true);
    });
});
