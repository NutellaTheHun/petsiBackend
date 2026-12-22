import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { InventoryAreaDto } from '../dto/inventory-area/inventory-area.dto';
import { InventoryArea } from '../entities/inventory-area.entity';
import { inventoryAreaToDto } from '../utils/entity-transformers/inventory-area.dto.transformer';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaService } from './inventory-area.service';

const P = `t${Date.now()}`;

describe('Inventory area service', () => {
    let testingUtil: InventoryAreaTestUtil;
    let service: InventoryAreaService;
    let testCtx: DatabaseTestContext;
    let areaRepo: Repository<InventoryArea>;

    let areas: InventoryArea[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);
        service = module.get<InventoryAreaService>(InventoryAreaService);
        areaRepo = module.get(getRepositoryToken(InventoryArea));

        ({ areas } = await testingUtil.seedAreas(P));
    });

    afterAll(async () => {
        await areaRepo.delete(areas.map((a) => a.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('area lifecycle (versioned full PUT)', () => {
        let area: InventoryArea;

        it('creates the area at version 1', async () => {
            area = await service.create(
                plainToInstance(InventoryAreaDto, {
                    name: `${P}-lifecycle-area`,
                }),
            );
            expect(area.id).toBeDefined();
            expect(area.name).toBe(`${P}-lifecycle-area`);
            expect(area.version).toBe(1);
        });

        it('updates with the current version and returns the next one', async () => {
            const updated = await service.update(
                area.id,
                inventoryAreaToDto(area, {
                    name: `${P}-lifecycle-area-updated`,
                }),
            );
            expect(updated.version).toBe(2);
            const reloaded = await areaRepo.findOneOrFail({
                where: { id: area.id },
            });
            expect(reloaded.name).toBe(`${P}-lifecycle-area-updated`);
            expect(reloaded.version).toBe(2);
            area = reloaded;
        });

        it('an echo update bumps the version', async () => {
            const updated = await service.update(
                area.id,
                inventoryAreaToDto(area),
            );
            expect(updated.version).toBe(3);
            area = await areaRepo.findOneOrFail({ where: { id: area.id } });
        });

        it('a stale version is VERSION_CONFLICT and leaves the area untouched', async () => {
            await expect(
                service.update(
                    area.id,
                    inventoryAreaToDto(area, {
                        name: `${P}-stale-rename`,
                        version: 2,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await areaRepo.findOneOrFail({
                where: { id: area.id },
            });
            expect(after.name).toBe(`${P}-lifecycle-area-updated`);
            expect(after.version).toBe(3);
        });

        it('should remove area', async () => {
            await service.remove(area.id);
            await expect(service.findOne(area.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded area in findAll results', async () => {
        const result = await service.findAll({ limit: 100 });
        const found = result.items.find((a) => a.id === areas[0].id);
        expect(found).toBeDefined();
    });

    it('should find one area with relations', async () => {
        const result = await service.findOne(areas[0].id, ['inventoryCounts']);
        expect(result.id).toBe(areas[0].id);
        expect(Array.isArray(result.inventoryCounts)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });
});
