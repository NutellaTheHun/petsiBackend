import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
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
        let row: OrderCategory;
        let service: OrderCategoryService;

        beforeAll(async () => {
            const module = await getOrdersTestingModule();
            service = module.get(OrderCategoryService);
            repo = module.get(getRepositoryToken(OrderCategory));
            row = await repo.save(repo.create({ name: `${P}-read` }));
        });

        afterAll(async () => {
            await repo.delete(row.id);
        });

        it('finds one with relations', async () => {
            const result = await service.findOne(row.id, ['orders']);
            expect(result.id).toBe(row.id);
            expect(Array.isArray(result.orders)).toBe(true);
        });
    });
});
