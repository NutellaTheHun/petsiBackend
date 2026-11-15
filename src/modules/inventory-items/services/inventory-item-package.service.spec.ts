import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { CreateInventoryItemPackageDto } from '../dto/inventory-item-package/create-inventory-item-package.dto';
import { UpdateInventoryItemPackageDto } from '../dto/inventory-item-package/update-inventory-item-package.dto';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { inventoryItemPackageToUpdateDto } from '../utils/entity-transformers/inventory-item-package.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemPackageService } from './inventory-item-package.service';

class TestableInventoryItemPackageService extends InventoryItemPackageService {
    async createEntityForTest(
        dto: CreateInventoryItemPackageDto,
        manager: EntityManager,
    ): Promise<InventoryItemPackage> {
        return this.createEntity(dto, manager);
    }
    async updateEntityForTest(
        dto: UpdateInventoryItemPackageDto,
        entity: InventoryItemPackage,
        manager: EntityManager,
    ): Promise<void> {
        return this.updateEntity(dto, manager, entity);
    }
}

const P = `t${Date.now()}`;

describe('Inventory Item Package Service', () => {
    let testingUtil: InventoryItemTestingUtil;
    let service: TestableInventoryItemPackageService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let repo: Repository<InventoryItemPackage>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let packages: InventoryItemPackage[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule({
            inventoryItemPackageServiceClass:
                TestableInventoryItemPackageService,
        });
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        service = module.get<TestableInventoryItemPackageService>(
            InventoryItemPackageService,
        );
        dataSource = module.get(DataSource);
        repo = module.get(getRepositoryToken(InventoryItemPackage));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        ({ packages } = await testingUtil.seedPackages(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(packages.map((row) => row.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('package lifecycle', () => {
        let created: InventoryItemPackage;

        it('should create package', async () => {
            const dto = plainToInstance(CreateInventoryItemPackageDto, {
                name: `${P}-package-create`,
                businessId: business.id,
            });
            await dataSource.transaction(async (manager) => {
                created = await service.createEntityForTest(dto, manager);
            });
            expect(created.id).toBeDefined();
            expect(created.name).toBe(dto.name);
            expect(created.businessId).toBe(business.id);
        });

        it('should update package', async () => {
            const dto = plainToInstance(UpdateInventoryItemPackageDto, {
                name: `${P}-package-updated`,
            });
            await dataSource.transaction(async (manager) => {
                await service.updateEntityForTest(dto, created, manager);
            });
            const reloaded = await repo.findOneOrFail({
                where: { id: created.id },
            });
            expect(reloaded.name).toBe(`${P}-package-updated`);
            expect(reloaded.businessId).toBe(business.id);
        });

        it('should remove package', async () => {
            await service.remove(created.id);
            await expect(service.findOne(created.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('create through the service stores the business from the DTO', async () => {
        const created = await service.create(
            plainToInstance(CreateInventoryItemPackageDto, {
                name: `${P}-package-via-service`,
                businessId: business.id,
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await repo.delete(created.id);
        });
        expect(created.businessId).toBe(business.id);
    });

    it('should find seeded package in findAll results', async () => {
        const result = await service.findAll();
        const found = result.items.find((row) => row.id === packages[0].id);
        expect(found).toBeDefined();
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('change detector on update', () => {
        let spy: jest.SpyInstance;

        beforeEach(() => {
            spy = jest.spyOn(
                InventoryItemPackageService.prototype as any,
                'updateEntity',
            );
        });

        afterEach(() => {
            spy.mockRestore();
        });

        it('skips updateEntity when name unchanged', async () => {
            const row = packages[0];
            const dto = inventoryItemPackageToUpdateDto(row);
            await service.update(row.id, dto);
            expect(spy).not.toHaveBeenCalled();
        });

        it('calls updateEntity when name changes', async () => {
            const row = packages[1];
            const dto = inventoryItemPackageToUpdateDto(row, {
                name: `${P}-package-renamed`,
            });
            await service.update(row.id, dto);
            expect(spy).toHaveBeenCalled();
            const reloaded = await repo.findOneOrFail({
                where: { id: row.id },
            });
            expect(reloaded.name).toBe(`${P}-package-renamed`);
        });
    });
});
