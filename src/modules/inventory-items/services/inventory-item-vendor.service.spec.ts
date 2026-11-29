import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { InventoryItemVendorDto } from '../dto/inventory-item-vendor/inventory-item-vendor.dto';
import { InventoryItemVendor } from '../entities/inventory-item-vendor.entity';
import { inventoryItemVendorToDto } from '../utils/entity-transformers/inventory-item-vendor.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemVendorService } from './inventory-item-vendor.service';

const P = `t${Date.now()}`;

describe('Inventory Item Vendor Service', () => {
    describeNamedLookupContract({
        P,
        getModule: () => getInventoryItemTestingModule(),
        service: InventoryItemVendorService,
        entity: InventoryItemVendor,
        dto: InventoryItemVendorDto,
        toDto: inventoryItemVendorToDto,
    });

    describe('reads', () => {
        let repo: Repository<InventoryItemVendor>;
        let businessRepo: Repository<Business>;
        let business: Business;
        let row: InventoryItemVendor;
        let service: InventoryItemVendorService;

        beforeAll(async () => {
            const module = await getInventoryItemTestingModule();
            service = module.get(InventoryItemVendorService);
            repo = module.get(getRepositoryToken(InventoryItemVendor));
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
