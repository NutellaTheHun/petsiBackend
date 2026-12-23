import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
import { MenuItemCategoryDto } from '../dto/menu-item-category/menu-item-category.dto';
import { MenuItemCategory } from '../entities/menu-item-category.entity';
import { menuItemCategoryToDto } from '../utils/entity-transformers/menu-item-category.dto.transfomer';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemCategoryService } from './menu-item-category.service';

const P = `t${Date.now()}`;

describe('Menu Item Category Service', () => {
    describeNamedLookupContract({
        P,
        getModule: () => getMenuItemTestingModule(),
        service: MenuItemCategoryService,
        entity: MenuItemCategory,
        dto: MenuItemCategoryDto,
        toDto: menuItemCategoryToDto,
    });

    describe('reads', () => {
        let repo: Repository<MenuItemCategory>;
        let row: MenuItemCategory;
        let service: MenuItemCategoryService;

        beforeAll(async () => {
            const module = await getMenuItemTestingModule();
            service = module.get(MenuItemCategoryService);
            repo = module.get(getRepositoryToken(MenuItemCategory));
            row = await repo.save(repo.create({ name: `${P}-read` }));
        });

        afterAll(async () => {
            await repo.delete(row.id);
        });

        it('finds one with relations', async () => {
            const result = await service.findOne(row.id, ['menuItems']);
            expect(result.id).toBe(row.id);
            expect(Array.isArray(result.menuItems)).toBe(true);
        });
    });
});
