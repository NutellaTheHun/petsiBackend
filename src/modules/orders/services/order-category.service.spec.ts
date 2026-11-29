import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { OrderCategoryDto } from '../dto/order-category/order-category.dto';
import { OrderCategory } from '../entities/order-category.entity';
import { orderCategoryToDto } from '../utils/entity-transformers/order-category.dto.transformer';
import { getOrdersTestingModule } from '../utils/order-testing.module';
import { OrderCategoryService } from './order-category.service';

const P = `t${Date.now()}`;

describe('Order Category Service', () => {
    describeNamedLookupContract({
        P,
        getModule: () => getOrdersTestingModule(),
        service: OrderCategoryService,
        entity: OrderCategory,
        dto: OrderCategoryDto,
        toDto: orderCategoryToDto,
    });

    describe('reads', () => {
        let repo: Repository<OrderCategory>;
        let businessRepo: Repository<Business>;
        let business: Business;
        let row: OrderCategory;
        let service: OrderCategoryService;

        beforeAll(async () => {
            const module = await getOrdersTestingModule();
            service = module.get(OrderCategoryService);
            repo = module.get(getRepositoryToken(OrderCategory));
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
            const result = await service.findOne(row.id, ['orders']);
            expect(result.id).toBe(row.id);
            expect(Array.isArray(result.orders)).toBe(true);
        });
    });
});
