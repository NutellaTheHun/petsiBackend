import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { CreateInventoryItemCategoryDto } from '../dto/inventory-item-category/create-inventory-item-category.dto';
import { UpdateInventoryItemCategoryDto } from '../dto/inventory-item-category/update-inventory-item-category.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { inventoryItemCategoryToUpdateDto } from '../utils/entity-transformers/inventory-item-category.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemCategoryService } from './inventory-item-category.service';

class TestableInventoryItemCategoryService extends InventoryItemCategoryService {
    async createEntityForTest(
        dto: CreateInventoryItemCategoryDto,
        manager: EntityManager,
    ): Promise<InventoryItemCategory> {
        return this.createEntity(dto, manager);
    }
    async updateEntityForTest(
        dto: UpdateInventoryItemCategoryDto,
        entity: InventoryItemCategory,
        manager: EntityManager,
    ): Promise<void> {
        return this.updateEntity(dto, manager, entity);
    }
}

const P = `t${Date.now()}`;

describe('Inventory Item Category Service', () => {
    let testingUtil: InventoryItemTestingUtil;
    let service: TestableInventoryItemCategoryService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let repo: Repository<InventoryItemCategory>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let categories: InventoryItemCategory[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule({
            inventoryItemCategoryServiceClass:
                TestableInventoryItemCategoryService,
        });
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        service = module.get<TestableInventoryItemCategoryService>(
            InventoryItemCategoryService,
        );
        dataSource = module.get(DataSource);
        repo = module.get(getRepositoryToken(InventoryItemCategory));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        ({ categories } = await testingUtil.seedCategories(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(categories.map((row) => row.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('category lifecycle', () => {
        let created: InventoryItemCategory;

        it('should create category', async () => {
            const dto = plainToInstance(CreateInventoryItemCategoryDto, {
                name: `${P}-category-create`,
                businessId: business.id,
            });
            await dataSource.transaction(async (manager) => {
                created = await service.createEntityForTest(dto, manager);
            });
            expect(created.id).toBeDefined();
            expect(created.name).toBe(dto.name);
            expect(created.businessId).toBe(business.id);
        });

        it('should update category', async () => {
            const dto = plainToInstance(UpdateInventoryItemCategoryDto, {
                name: `${P}-category-updated`,
            });
            await dataSource.transaction(async (manager) => {
                await service.updateEntityForTest(dto, created, manager);
            });
            const reloaded = await repo.findOneOrFail({
                where: { id: created.id },
            });
            expect(reloaded.name).toBe(`${P}-category-updated`);
            expect(reloaded.businessId).toBe(business.id);
        });

        it('should remove category', async () => {
            await service.remove(created.id);
            await expect(service.findOne(created.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('create through the service stores the business from the DTO', async () => {
        const created = await service.create(
            plainToInstance(CreateInventoryItemCategoryDto, {
                name: `${P}-category-via-service`,
                businessId: business.id,
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await repo.delete(created.id);
        });
        expect(created.businessId).toBe(business.id);
    });

    it('should find seeded category in findAll results', async () => {
        const result = await service.findAll();
        const found = result.items.find((row) => row.id === categories[0].id);
        expect(found).toBeDefined();
    });

    it('should find one category with relations', async () => {
        const result = await service.findOne(categories[0].id, [
            'inventoryItems',
        ]);
        expect(result.id).toBe(categories[0].id);
        expect(Array.isArray(result.inventoryItems)).toBe(true);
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
                InventoryItemCategoryService.prototype as any,
                'updateEntity',
            );
        });

        afterEach(() => {
            spy.mockRestore();
        });

        it('skips updateEntity when name unchanged', async () => {
            const row = categories[0];
            const dto = inventoryItemCategoryToUpdateDto(row);
            await service.update(row.id, dto);
            expect(spy).not.toHaveBeenCalled();
        });

        it('calls updateEntity when name changes', async () => {
            const row = categories[1];
            const dto = inventoryItemCategoryToUpdateDto(row, {
                name: `${P}-category-renamed`,
            });
            await service.update(row.id, dto);
            expect(spy).toHaveBeenCalled();
            const reloaded = await repo.findOneOrFail({
                where: { id: row.id },
            });
            expect(reloaded.name).toBe(`${P}-category-renamed`);
        });
    });
});
