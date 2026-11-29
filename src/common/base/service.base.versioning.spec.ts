import { CacheModule } from '@nestjs/cache-manager';
import { Injectable } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import {
    getRepositoryToken,
    InjectRepository,
    TypeOrmModule,
} from '@nestjs/typeorm';
import {
    Column,
    Entity,
    EntityManager,
    PrimaryGeneratedColumn,
    Repository,
} from 'typeorm';
import { TypeORMPostgresTestingModule } from '../../infrastructure/database/typeorm/configs/TypeORMPostgresTesting';
import { RequestContextModule } from '../../modules/request-context/request-context.module';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { DatabaseTestContext } from '../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../test/mocks/test-request-context.service';
import { DtoValidationException } from '../exceptions/dto-validation-exception';
import { VersionConflictException } from '../exceptions/version-conflict.exception';
import { EntityBase } from './entity.base';
import { EntityVersionColumn } from './entity-version';
import { ServiceBase } from './service.base';

const P = `t${Date.now()}`;

interface ProbeDto {
    name: string;
    version?: number;
}

/** Test-only root entity that opted into versioning. */
@Entity('service_base_versioned_probe')
class VersionedProbe {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    name: string;

    @EntityVersionColumn()
    version: number;
}

/** Test-only root entity without a version column (an unmigrated entity). */
@Entity('service_base_unversioned_probe')
class UnversionedProbe {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    name: string;
}

type VersionedProbeEntity = EntityBase<VersionedProbe, ProbeDto, ProbeDto>;
type UnversionedProbeEntity = EntityBase<UnversionedProbe, ProbeDto, ProbeDto>;

@Injectable()
class VersionedProbeService extends ServiceBase<VersionedProbeEntity> {
    constructor(
        @InjectRepository(VersionedProbe) repo: Repository<VersionedProbe>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'VersionedProbeService', requestContextService);
    }

    protected async createEntity(
        dto: ProbeDto,
        manager: EntityManager,
    ): Promise<VersionedProbe> {
        // a naive copy: the base must still start the row at 1
        return manager.save(manager.create(VersionedProbe, { ...dto }));
    }

    protected async updateEntity(
        dto: ProbeDto,
        _manager: EntityManager,
        entity: VersionedProbe,
    ): Promise<void> {
        // a naive copy: the base must keep the bump, not the sent version
        Object.assign(entity, dto);
    }
}

@Injectable()
class UnversionedProbeService extends ServiceBase<UnversionedProbeEntity> {
    constructor(
        @InjectRepository(UnversionedProbe) repo: Repository<UnversionedProbe>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'UnversionedProbeService', requestContextService);
    }

    protected async createEntity(
        dto: ProbeDto,
        manager: EntityManager,
    ): Promise<UnversionedProbe> {
        return manager.save(manager.create(UnversionedProbe, dto));
    }

    protected async updateEntity(
        dto: ProbeDto,
        _manager: EntityManager,
        entity: UnversionedProbe,
    ): Promise<void> {
        if (dto.name !== undefined) entity.name = dto.name;
    }
}

describe('ServiceBase optimistic versioning', () => {
    let module: TestingModule;
    let service: VersionedProbeService;
    let unversioned: UnversionedProbeService;
    let repo: Repository<VersionedProbe>;
    let unversionedRepo: Repository<UnversionedProbe>;
    let testCtx: DatabaseTestContext;

    beforeAll(async () => {
        module = await Test.createTestingModule({
            imports: [
                ConfigModule.forRoot({ isGlobal: true }),
                TypeORMPostgresTestingModule([
                    VersionedProbe,
                    UnversionedProbe,
                ]),
                TypeOrmModule.forFeature([VersionedProbe, UnversionedProbe]),
                CacheModule.register(),
                RequestContextModule,
            ],
            providers: [VersionedProbeService, UnversionedProbeService],
        })
            .overrideProvider(RequestContextService)
            .useClass(TestRequestContextService)
            .compile();

        service = module.get(VersionedProbeService);
        unversioned = module.get(UnversionedProbeService);
        repo = module.get(getRepositoryToken(VersionedProbe));
        unversionedRepo = module.get(getRepositoryToken(UnversionedProbe));
    });

    afterAll(async () => {
        await module.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function createProbe(suffix: string): Promise<VersionedProbe> {
        const probe = await service.create({ name: `${P}-${suffix}` });
        testCtx.addCleanupFunction(async () => {
            await repo.delete(probe.id);
        });
        return probe;
    }

    const storedVersion = async (id: number) =>
        (await repo.findOneByOrFail({ id })).version;

    describe('create', () => {
        it('starts at version 1 and ignores a sent version', async () => {
            const dto: ProbeDto = { name: `${P}-create`, version: 7 };
            const probe = await service.create(dto);
            testCtx.addCleanupFunction(async () => {
                await repo.delete(probe.id);
            });

            expect(await storedVersion(probe.id)).toBe(1);
            // the caller's DTO is not mutated
            expect(dto.version).toBe(7);
        });
    });

    describe('update (compare-and-set)', () => {
        it('succeeds with the current version and returns the next one', async () => {
            const probe = await createProbe('cas-ok');

            const updated = await service.update(probe.id, {
                name: `${P}-cas-ok-renamed`,
                version: 1,
            });

            expect(updated.version).toBe(2);
            const stored = await repo.findOneByOrFail({ id: probe.id });
            expect(stored).toMatchObject({
                name: `${P}-cas-ok-renamed`,
                version: 2,
            });
        });

        it('bumps on an echo update', async () => {
            const probe = await createProbe('echo');

            await service.update(probe.id, { name: probe.name, version: 1 });

            expect(await storedVersion(probe.id)).toBe(2);
        });

        it('rejects a stale version with VERSION_CONFLICT and leaves the row untouched', async () => {
            const probe = await createProbe('stale');
            await service.update(probe.id, { name: probe.name, version: 1 });

            await expect(
                service.update(probe.id, {
                    name: `${P}-stale-lost`,
                    version: 1,
                }),
            ).rejects.toThrow(VersionConflictException);

            const stored = await repo.findOneByOrFail({ id: probe.id });
            expect(stored).toMatchObject({ name: probe.name, version: 2 });
        });

        it('rejects a missing version as a DTO-layer INVALID_REQUEST on version', async () => {
            const probe = await createProbe('missing');

            const err = (await service
                .update(probe.id, { name: `${P}-missing-x` })
                .catch((e: unknown) => e)) as DtoValidationException;

            expect(err).toBeInstanceOf(DtoValidationException);
            expect(err.fieldPaths()).toEqual(['version']);
            expect(await storedVersion(probe.id)).toBe(1);
        });
    });

    describe('bumpVersion', () => {
        it('runs the work and the increment in one transaction, then invalidates the cache', async () => {
            const probe = await createProbe('bump');
            const invalidate = jest.spyOn(service, 'invalidateCache');

            await service.bumpVersion([probe.id], async (manager) => {
                await manager.update(VersionedProbe, probe.id, {
                    name: `${P}-bump-reverted`,
                });
            });

            const stored = await repo.findOneByOrFail({ id: probe.id });
            expect(stored).toMatchObject({
                name: `${P}-bump-reverted`,
                version: 2,
            });
            expect(invalidate).toHaveBeenCalledWith([probe.id]);
            invalidate.mockRestore();
        });

        it('rolls the work and the bump back together when the work fails', async () => {
            const probe = await createProbe('bump-fail');

            await expect(
                service.bumpVersion([probe.id], async (manager) => {
                    await manager.update(VersionedProbe, probe.id, {
                        name: `${P}-bump-fail-x`,
                    });
                    throw new Error('work failed');
                }),
            ).rejects.toThrow('work failed');

            const stored = await repo.findOneByOrFail({ id: probe.id });
            expect(stored).toMatchObject({ name: probe.name, version: 1 });
        });

        it('makes a client holding the old version conflict', async () => {
            const probe = await createProbe('bump-conflict');
            await service.bumpVersion([probe.id]);

            await expect(
                service.update(probe.id, { name: probe.name, version: 1 }),
            ).rejects.toThrow(VersionConflictException);
        });

        it('incrementVersion bumps inside the caller transaction', async () => {
            const probe = await createProbe('increment');

            await repo.manager.transaction((manager) =>
                service.incrementVersion(manager, [probe.id]),
            );

            expect(await storedVersion(probe.id)).toBe(2);
        });
    });

    describe('unversioned entity (not opted in)', () => {
        it('updates without a version, as before', async () => {
            const probe = await unversioned.create({ name: `${P}-plain` });
            testCtx.addCleanupFunction(async () => {
                await unversionedRepo.delete(probe.id);
            });

            await unversioned.update(probe.id, { name: `${P}-plain-renamed` });

            expect(
                (await unversionedRepo.findOneByOrFail({ id: probe.id })).name,
            ).toBe(`${P}-plain-renamed`);
            expect(unversioned.isVersioned()).toBe(false);
        });

        it('refuses a bump', async () => {
            await expect(unversioned.bumpVersion([1])).rejects.toThrow(
                /without a version column/,
            );
        });
    });
});
