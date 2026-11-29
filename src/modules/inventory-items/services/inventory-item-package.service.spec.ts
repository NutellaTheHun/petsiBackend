import { describeNamedLookupContract } from '../../../test/named-lookup.suite';
import { InventoryItemPackageDto } from '../dto/inventory-item-package/inventory-item-package.dto';
import { InventoryItemPackage } from '../entities/inventory-item-package.entity';
import { inventoryItemPackageToDto } from '../utils/entity-transformers/inventory-item-package.dto.transformer';
import { getInventoryItemTestingModule } from '../utils/inventory-item-testing-module';
import { InventoryItemPackageService } from './inventory-item-package.service';

const P = `t${Date.now()}`;

describe('Inventory Item Package Service', () => {
    describeNamedLookupContract({
        P,
        getModule: () => getInventoryItemTestingModule(),
        service: InventoryItemPackageService,
        entity: InventoryItemPackage,
        dto: InventoryItemPackageDto,
        toDto: inventoryItemPackageToDto,
    });
});
