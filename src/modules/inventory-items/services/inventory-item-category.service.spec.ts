import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { InventoryItemCategoryDto } from '../dto/inventory-item-category/inventory-item-category.dto';
import { InventoryItemCategory } from '../entities/inventory-item-category.entity';
import { inventoryItemCategoryToDto } from '../utils/entity-transformers/inventory-item-category.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemCategoryService } from './inventory-item-category.service';

const P = `t${Date.now()}`;

describe('Inventory Item Category Service', () => {
    describeNamedLookupContract({
        P,
        getModule: () => getInventoryItemTestingModule(),
        service: InventoryItemCategoryService,
        entity: InventoryItemCategory,
        dto: InventoryItemCategoryDto,
        toDto: inventoryItemCategoryToDto,
    });

    describe('reads', () => {
        let repo: Repository<InventoryItemCategory>;
        let businessRepo: Repository<Business>;
        let business: Business;
        let row: InventoryItemCategory;
        let service: InventoryItemCategoryService;

        beforeAll(async () => {
            const module = await getInventoryItemTestingModule();
            service = module.get(InventoryItemCategoryService);
            repo = module.get(getRepositoryToken(InventoryItemCategory));
            businessRepo = module.get(getRepositoryToken(Business));
            business = await seedBusiness(businessRepo, P);
            row = await repo.save(
                repo.create({ name: `${P}-read`, businessId: business.id }),
            );
        });

        afterAll(async () => {
            await repo.delete(row.id);
            await businessRepo.delete(business.id);
        });

        it('finds one with relations', async () => {
            const result = await service.findOne(row.id, ['inventoryItems']);
            expect(result.id).toBe(row.id);
            expect(Array.isArray(result.inventoryItems)).toBe(true);
        });
    });
});
