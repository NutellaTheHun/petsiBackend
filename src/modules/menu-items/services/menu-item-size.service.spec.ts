import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
import { MenuItemSizeDto } from '../dto/menu-item-size/menu-item-size.dto';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { menuItemSizeToDto } from '../utils/entity-transformers/menu-item-size.dto.transfomer';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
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
});
