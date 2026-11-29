import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemSizeDto } from '../dto/menu-item-size/menu-item-size.dto';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { menuItemSizeToDto } from '../utils/entity-transformers/menu-item-size.dto.transfomer';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MenuItemSizeService } from './menu-item-size.service';

const P = `t${Date.now()}`;

describe('menu item size service', () => {
    describeNamedLookupContract({
        P,
        getModule: () => getMenuItemTestingModule(),
        service: MenuItemSizeService,
        entity: MenuItemSize,
        dto: MenuItemSizeDto,
        toDto: menuItemSizeToDto,
    });

    // The one test of ServiceBase's generic business filter (findAll's
    // options.businessId); other services don't repeat it.
    describe('business filter', () => {
        let service: MenuItemSizeService;
        let sizeRepo: Repository<MenuItemSize>;
        let businessRepo: Repository<Business>;

        let business: Business;
        let otherBusiness: Business;
        let sizes: MenuItemSize[];
        let otherBusinessSize: MenuItemSize;

        beforeAll(async () => {
            const module: TestingModule = await getMenuItemTestingModule();
            const testingUtil =
                module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
            service = module.get(MenuItemSizeService);
            sizeRepo = module.get(getRepositoryToken(MenuItemSize));
            businessRepo = module.get(getRepositoryToken(Business));

            business = await seedBusiness(businessRepo, P);
            otherBusiness = await seedBusiness(
                businessRepo,
                P,
                'other-business',
            );
            ({ sizes } = await testingUtil.seedSizes(P, business.id));
            otherBusinessSize = await sizeRepo.save(
                sizeRepo.create({
                    name: `${P}-other-business-size`,
                    businessId: otherBusiness.id,
                }),
            );
        });

        afterAll(async () => {
            await sizeRepo.delete([
                ...sizes.map((s) => s.id),
                otherBusinessSize.id,
            ]);
            await businessRepo.delete([business.id, otherBusiness.id]);
        });

        it('includes a row under its own business', async () => {
            const result = await service.findAll({
                businessId: business.id,
                limit: 0,
            });
            const ids = result.items.map((s) => s.id);
            expect(ids).toEqual(expect.arrayContaining(sizes.map((s) => s.id)));
            expect(ids).not.toContain(otherBusinessSize.id);
        });

        it('excludes a row under the other business', async () => {
            const result = await service.findAll({
                businessId: otherBusiness.id,
                limit: 0,
            });
            const ids = result.items.map((s) => s.id);
            expect(ids).toEqual([otherBusinessSize.id]);
        });

        it('omitted means every business', async () => {
            const result = await service.findAll({ limit: 0 });
            const ids = result.items.map((s) => s.id);
            expect(ids).toEqual(
                expect.arrayContaining([sizes[0].id, otherBusinessSize.id]),
            );
        });

        it('findOne by id ignores business', async () => {
            const found = await service.findOne(otherBusinessSize.id);
            expect(found.businessId).toBe(otherBusiness.id);
        });
    });
});
