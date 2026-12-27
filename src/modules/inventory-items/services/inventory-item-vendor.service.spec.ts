import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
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
        let row: InventoryItemVendor;
        let service: InventoryItemVendorService;

        beforeAll(async () => {
            const module = await getInventoryItemTestingModule();
            service = module.get(InventoryItemVendorService);
            repo = module.get(getRepositoryToken(InventoryItemVendor));
            row = await repo.save(repo.create({ name: `${P}-read` }));
        });

        afterAll(async () => {
            await repo.delete(row.id);
        });

        it('finds one with relations', async () => {
            const result = await service.findOne(row.id, ['inventoryItems']);
            expect(result.id).toBe(row.id);
            expect(Array.isArray(result.inventoryItems)).toBe(true);
        });
    });
});
