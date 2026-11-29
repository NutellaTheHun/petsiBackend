import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { Business } from '../../modules/businesses/entities/business.entity';
import { seedBusiness } from '../../modules/businesses/utils/business-test.util';
import { InventoryItemVendor } from '../../modules/inventory-items/entities/inventory-item-vendor.entity';
import { InventoryItemVendorService } from '../../modules/inventory-items/services/inventory-item-vendor.service';
import { inventoryItemVendorToDto } from '../../modules/inventory-items/utils/entity-transformers/inventory-item-vendor.dto.transformer';
import { getInventoryItemTestingModule } from '../../modules/inventory-items/utils/inventory-item-testing-module';
import { DatabaseTestContext } from '../../test/DatabaseTestContext';
import { createHttpTestApp } from '../../test/http-test-app';
import { PaginatedResult } from '../dto/paginated-result';

const P = `t${Date.now()}`;

/**
 * Cache invalidation lives in `ServiceBase`'s write path, so a write made
 * through the service directly (an internal writer, not a route) leaves no
 * stale cached read behind. Exercised through the vendor routes.
 */
describe('service write path invalidates cached reads (HTTP)', () => {
    let app: INestApplication;
    let service: InventoryItemVendorService;
    let vendorRepo: Repository<InventoryItemVendor>;
    let businessRepo: Repository<Business>;
    let business: Business;
    let testCtx: DatabaseTestContext;

    const getOne = async (id: number) =>
        (
            await request(app.getHttpServer())
                .get(`/inventory-item-vendors/${id}`)
                .expect(200)
        ).body as InventoryItemVendor;

    const list = async (businessId?: number) =>
        (
            await request(app.getHttpServer())
                .get('/inventory-item-vendors')
                .query({ limit: 1000, ...(businessId ? { businessId } : {}) })
                .expect(200)
        ).body as PaginatedResult<InventoryItemVendor>;

    const nameIn = (page: PaginatedResult<InventoryItemVendor>, id: number) =>
        page.items.find((v) => v.id === id)?.name;

    async function seedVendor(suffix: string): Promise<InventoryItemVendor> {
        const vendor = await vendorRepo.save(
            vendorRepo.create({
                name: `${P}-${suffix}`,
                businessId: business.id,
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await vendorRepo.delete(vendor.id);
        });
        return vendor;
    }

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        service = module.get(InventoryItemVendorService);
        vendorRepo = module.get(getRepositoryToken(InventoryItemVendor));
        businessRepo = module.get(getRepositoryToken(Business));
        business = await seedBusiness(businessRepo, P);

        // not about access control
        ({ app } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        await vendorRepo.delete({ businessId: business.id });
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('a cached read is served until a write (control)', async () => {
        const vendor = await seedVendor('control');
        await getOne(vendor.id);

        // behind the service's back: no invalidation
        await vendorRepo.update(vendor.id, { name: `${P}-control-repo` });

        expect((await getOne(vendor.id)).name).toBe(`${P}-control`);
    });

    it('update through the service refreshes a cached findOne', async () => {
        const vendor = await seedVendor('one');
        expect((await getOne(vendor.id)).name).toBe(`${P}-one`);

        await service.update(
            vendor.id,
            inventoryItemVendorToDto(vendor, { name: `${P}-one-renamed` }),
        );

        expect((await getOne(vendor.id)).name).toBe(`${P}-one-renamed`);
    });

    it('update through the service refreshes cached lists, including a business-filtered one', async () => {
        const vendor = await seedVendor('list');
        expect(nameIn(await list(), vendor.id)).toBe(`${P}-list`);
        expect(nameIn(await list(business.id), vendor.id)).toBe(`${P}-list`);

        await service.update(
            vendor.id,
            inventoryItemVendorToDto(vendor, { name: `${P}-list-renamed` }),
        );

        expect(nameIn(await list(), vendor.id)).toBe(`${P}-list-renamed`);
        expect(nameIn(await list(business.id), vendor.id)).toBe(
            `${P}-list-renamed`,
        );
    });

    it('create through the service refreshes cached lists', async () => {
        await list();
        await list(business.id);

        const created = await service.create({
            businessId: business.id,
            name: `${P}-created`,
        });
        testCtx.addCleanupFunction(async () => {
            await vendorRepo.delete(created.id);
        });

        expect(nameIn(await list(), created.id)).toBe(`${P}-created`);
        expect(nameIn(await list(business.id), created.id)).toBe(
            `${P}-created`,
        );
    });

    it('remove through the service refreshes cached lists and the cached findOne', async () => {
        const vendor = await service.create({
            businessId: business.id,
            name: `${P}-removed`,
        });
        await getOne(vendor.id);
        expect(nameIn(await list(), vendor.id)).toBeDefined();
        expect(nameIn(await list(business.id), vendor.id)).toBeDefined();

        expect(await service.remove(vendor.id)).toBe(true);

        expect(nameIn(await list(), vendor.id)).toBeUndefined();
        expect(nameIn(await list(business.id), vendor.id)).toBeUndefined();
        await request(app.getHttpServer())
            .get(`/inventory-item-vendors/${vendor.id}`)
            .expect(404);
    });
});
