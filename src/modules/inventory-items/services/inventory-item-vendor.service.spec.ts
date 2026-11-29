import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { CreateInventoryItemVendorDto } from '../dto/inventory-item-vendor/create-inventory-item-vendor.dto';
import { UpdateInventoryItemVendorDto } from '../dto/inventory-item-vendor/update-inventory-item-vendor.dto';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { inventoryItemVendorToUpdateDto } from '../utils/entity-transformers/inventory-item-vendor.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemTestingUtil } from '../utils/inventory-item-testing.util';
import { InventoryItemVendorValidator } from '../validators/inventory-item-vendor.validator';
import { InventoryItemVendorService } from './inventory-item-vendor.service';

class TestableInventoryItemVendorService extends InventoryItemVendorService {
    async createEntityForTest(
        dto: CreateInventoryItemVendorDto,
        manager: EntityManager,
    ): Promise<InventoryItemVendor> {
        return this.createEntity(dto, manager);
    }
    async updateEntityForTest(
        dto: UpdateInventoryItemVendorDto,
        entity: InventoryItemVendor,
        manager: EntityManager,
    ): Promise<void> {
        return this.updateEntity(dto, manager, entity);
    }
}

const P = `t${Date.now()}`;

describe('Inventory Item Vendor Service', () => {
    let testingUtil: InventoryItemTestingUtil;
    let service: TestableInventoryItemVendorService;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let repo: Repository<InventoryItemVendor>;
    let businessRepo: Repository<Business>;
    let validator: InventoryItemVendorValidator;

    let business: Business;
    let vendors: InventoryItemVendor[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule({
            inventoryItemVendorServiceClass: TestableInventoryItemVendorService,
        });
        testingUtil = module.get<InventoryItemTestingUtil>(
            InventoryItemTestingUtil,
        );
        service = module.get<TestableInventoryItemVendorService>(
            InventoryItemVendorService,
        );
        dataSource = module.get(DataSource);
        repo = module.get(getRepositoryToken(InventoryItemVendor));
        businessRepo = module.get(getRepositoryToken(Business));
        validator = module.get(InventoryItemVendorValidator);

        business = await seedBusiness(businessRepo, P);
        ({ vendors } = await testingUtil.seedVendors(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(vendors.map((row) => row.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('vendor lifecycle', () => {
        let created: InventoryItemVendor;

        it('should create vendor', async () => {
            const dto = plainToInstance(CreateInventoryItemVendorDto, {
                name: `${P}-vendor-create`,
                businessId: business.id,
            });
            await dataSource.transaction(async (manager) => {
                created = await service.createEntityForTest(dto, manager);
            });
            expect(created.id).toBeDefined();
            expect(created.name).toBe(dto.name);
            expect(created.businessId).toBe(business.id);
        });

        it('should update vendor', async () => {
            const dto = plainToInstance(UpdateInventoryItemVendorDto, {
                name: `${P}-vendor-updated`,
            });
            await dataSource.transaction(async (manager) => {
                await service.updateEntityForTest(dto, created, manager);
            });
            const reloaded = await repo.findOneOrFail({
                where: { id: created.id },
            });
            expect(reloaded.name).toBe(`${P}-vendor-updated`);
            expect(reloaded.businessId).toBe(business.id);
        });

        it('should remove vendor', async () => {
            await service.remove(created.id);
            await expect(service.findOne(created.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('create through the service stores the business from the DTO', async () => {
        const created = await service.create(
            plainToInstance(CreateInventoryItemVendorDto, {
                name: `${P}-vendor-via-service`,
                businessId: business.id,
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await repo.delete(created.id);
        });
        expect(created.businessId).toBe(business.id);
    });

    it('should find seeded vendor in findAll results', async () => {
        const result = await service.findAll();
        const found = result.items.find((row) => row.id === vendors[0].id);
        expect(found).toBeDefined();
    });

    it('should find one vendor with relations', async () => {
        const result = await service.findOne(vendors[0].id, ['inventoryItems']);
        expect(result.id).toBe(vendors[0].id);
        expect(Array.isArray(result.inventoryItems)).toBe(true);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    it('update throws NotFoundException for a nonexistent id before validating', async () => {
        const validateSpy = jest.spyOn(validator, 'validate');
        try {
            // A duplicate name: would be a VALIDATION_ERROR if validation ran.
            await expect(
                service.update(
                    9_999_999,
                    plainToInstance(UpdateInventoryItemVendorDto, {
                        name: vendors[0].name,
                    }),
                ),
            ).rejects.toThrow(NotFoundException);
            expect(validateSpy).not.toHaveBeenCalled();
        } finally {
            validateSpy.mockRestore();
        }
    });

    describe('update', () => {
        let spy: jest.SpyInstance;

        beforeEach(() => {
            spy = jest.spyOn(
                InventoryItemVendorService.prototype as any,
                'updateEntity',
            );
        });

        afterEach(() => {
            spy.mockRestore();
        });

        it('calls updateEntity when name changes', async () => {
            const row = vendors[1];
            const dto = inventoryItemVendorToUpdateDto(row, {
                name: `${P}-vendor-renamed`,
            });
            await service.update(row.id, dto);
            expect(spy).toHaveBeenCalled();
            const reloaded = await repo.findOneOrFail({
                where: { id: row.id },
            });
            expect(reloaded.name).toBe(`${P}-vendor-renamed`);
        });
    });
});
