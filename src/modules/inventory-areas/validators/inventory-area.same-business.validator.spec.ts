import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { InventoryItemPackage } from '../../inventory-items/entities/inventory-item-package.entity';
import { InventoryItemSize } from '../../inventory-items/entities/inventory-item-size.entity';
import { InventoryItem } from '../../inventory-items/entities/inventory-item.entity';
import { Location } from '../../locations/entities/location.entity';
import { seedLocation } from '../../locations/utils/location-test.util';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { CreateInventoryAreaCountDto } from '../dto/inventory-area-count/create-inventory-area-count.dto';
import { UpdateInventoryAreaCountDto } from '../dto/inventory-area-count/update-inventory-area-count.dto';
import { CreateInventoryAreaItemDto } from '../dto/inventory-area-item/create-inventory-area-item.dto';
import { NestedCreateInventoryAreaItemDto } from '../dto/inventory-area-item/nested-create-inventory-area-item.dto';
import { InventoryAreaCount } from '../entities/inventory-area-count.entity';
import { InventoryArea } from '../entities/inventory-area.entity';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaCountValidator } from './inventory-area-count.validator';
import { InventoryAreaItemValidator } from './inventory-area-item.validator';

const P = `t${Date.now()}`;

/** One business's inventory item, with its package and one size. */
interface StockFixture {
    pkg: InventoryItemPackage;
    item: InventoryItem;
    size: InventoryItemSize;
}

/**
 * Same-business edge on inventory counts: a counted item's inventory item
 * must be in the business of the count's location (the area's location). A
 * Cake Shop count is checked against Petsi stock.
 */
describe('inventory area same-business edge', () => {
    let countValidator: InventoryAreaCountValidator;
    let itemValidator: InventoryAreaItemValidator;

    let businessRepo: Repository<Business>;
    let tenantRepo: Repository<Tenant>;
    let locationRepo: Repository<Location>;
    let areaRepo: Repository<InventoryArea>;
    let countRepo: Repository<InventoryAreaCount>;
    let packageRepo: Repository<InventoryItemPackage>;
    let itemRepo: Repository<InventoryItem>;
    let sizeRepo: Repository<InventoryItemSize>;

    let cakeShop: Business;
    let petsi: Business;
    let tenant: Tenant;
    let cakeLocation: Location;
    let cakeArea: InventoryArea;
    let cakeCount: InventoryAreaCount;
    let cake: StockFixture;
    let foreign: StockFixture;

    async function seedStock(
        businessId: number,
        tag: string,
    ): Promise<StockFixture> {
        const pkg = await packageRepo.save({
            businessId,
            name: `${P}-${tag}-pkg`,
        });
        const item = await itemRepo.save({
            businessId,
            name: `${P}-${tag}-item`,
        });
        const size = await sizeRepo.save({
            inventoryItem: item,
            package: pkg,
            unit: 'lb',
            measureAmount: 1,
        } as InventoryItemSize);
        return { pkg, item, size };
    }

    async function deleteStock(f: StockFixture): Promise<void> {
        await sizeRepo.delete(f.size.id);
        await itemRepo.delete(f.item.id);
        await packageRepo.delete(f.pkg.id);
    }

    const countedLine = (f: StockFixture, createId = 'c1') =>
        plainToInstance(NestedCreateInventoryAreaItemDto, {
            createId,
            countedInventoryItemId: f.item.id,
            countedItemSizeId: f.size.id,
            amount: 1,
        });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        countValidator = module.get(InventoryAreaCountValidator);
        itemValidator = module.get(InventoryAreaItemValidator);

        businessRepo = module.get(getRepositoryToken(Business));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        locationRepo = module.get(getRepositoryToken(Location));
        areaRepo = module.get(getRepositoryToken(InventoryArea));
        countRepo = module.get(getRepositoryToken(InventoryAreaCount));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        itemRepo = module.get(getRepositoryToken(InventoryItem));
        sizeRepo = module.get(getRepositoryToken(InventoryItemSize));

        cakeShop = await seedBusiness(businessRepo, P, 'cake-shop');
        petsi = await seedBusiness(businessRepo, P, 'petsi');
        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-subdomain`,
        });
        cakeLocation = await seedLocation(
            locationRepo,
            P,
            cakeShop,
            tenant,
            'cake-location',
        );
        cakeArea = await areaRepo.save({
            name: `${P}-cake-area`,
            locationId: cakeLocation.id,
        });
        cakeCount = await countRepo.save({
            inventoryArea: cakeArea,
            locationId: cakeLocation.id,
        } as InventoryAreaCount);
        cake = await seedStock(cakeShop.id, 'cake');
        foreign = await seedStock(petsi.id, 'petsi');
    });

    afterAll(async () => {
        await deleteStock(foreign);
        await deleteStock(cake);
        await countRepo.delete(cakeCount.id);
        await areaRepo.delete(cakeArea.id);
        await locationRepo.delete(cakeLocation.id);
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete([petsi.id, cakeShop.id]);
    });

    it('accepts a Cake Shop count of Cake Shop stock', async () => {
        const dto = plainToInstance(CreateInventoryAreaCountDto, {
            inventoryAreaId: cakeArea.id,
            countedInventoryItems: [countedLine(cake)],
        });
        const errors = await countValidator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('inventory area item → inventory item: rejects an item of another business on create', async () => {
        const dto = plainToInstance(CreateInventoryAreaCountDto, {
            inventoryAreaId: cakeArea.id,
            countedInventoryItems: [countedLine(foreign)],
        });
        const errors = await countValidator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'countedInventoryItems', id: 'c1' }],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'countedInventoryItem',
            ]),
        );
    });

    it('inventory area item → inventory item: rejects an item of another business on update', async () => {
        const dto = plainToInstance(UpdateInventoryAreaCountDto, {
            inventoryAreaId: cakeArea.id,
            countedInventoryItems: [
                countedLine(cake),
                countedLine(foreign, 'c2'),
            ],
        });
        const errors = await countValidator.validateDto(dto, cakeCount.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'countedInventoryItems', id: 'c2' }],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'countedInventoryItem',
            ]),
        );
    });

    it('inventory area item → inventory item (standalone create): compares against the parent count location', async () => {
        const dto = plainToInstance(CreateInventoryAreaItemDto, {
            parentInventoryCountId: cakeCount.id,
            countedInventoryItemId: foreign.item.id,
            countedItemSizeId: foreign.size.id,
            amount: 1,
            locationId: cakeLocation.id,
        });
        const errors = await itemValidator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'countedInventoryItem',
            ]),
        );
    });
});
