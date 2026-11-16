import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryItemSize } from '../inventory-items/entities/inventory-item-size.entity';
import { InventoryItem } from '../inventory-items/entities/inventory-item.entity';
import { InventoryItemsModule } from '../inventory-items/inventory-items.module';
import { Location } from '../locations/entities/location.entity';
import { LocationsModule } from '../locations/locations.module';
import { RequestContextModule } from '../request-context/request-context.module';
import { InventoryAreaCountBuilder } from './builders/inventory-area-count.builder';
import { InventoryAreaItemBuilder } from './builders/inventory-area-item.builder';
import { InventoryAreaBuilder } from './builders/inventory-area.builder';
import { InventoryAreaCountController } from './controllers/inventory-area-count.controller';
import { InventoryAreaItemController } from './controllers/inventory-area-item.controller';
import { InventoryAreaController } from './controllers/inventory-area.controller';
import { InventoryAreaCount } from './entities/inventory-area-count.entity';
import { InventoryAreaItem } from './entities/inventory-area-item.entity';
import { InventoryArea } from './entities/inventory-area.entity';
import { InventoryAreaCountService } from './services/inventory-area-count.service';
import { InventoryAreaItemService } from './services/inventory-area-item.service';
import { InventoryAreaService } from './services/inventory-area.service';
import { InventoryAreaCountChangeDetector } from './utils/change-detectors/inventory-area-count.change-detector';
import { InventoryAreaItemChangeDetector } from './utils/change-detectors/inventory-area-item.change-detector';
import { InventoryAreaChangeDetector } from './utils/change-detectors/inventory-area.change-detector';
import { InventoryAreaItemComposer } from './utils/composers/inventory-area-item.composer';
import { InventoryAreaTestUtil } from './utils/inventory-area-test.util';
import { InventoryAreaCountValidator } from './validators/inventory-area-count.validator';
import { InventoryAreaItemValidator } from './validators/inventory-area-item.validator';
import { InventoryAreaValidator } from './validators/inventory-area.validator';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            InventoryArea,
            InventoryAreaCount,
            InventoryAreaItem,
            InventoryItem,
            InventoryItemSize,
            Location,
        ]),
        InventoryItemsModule,
        LocationsModule,
        CacheModule.register(),
        RequestContextModule,
    ],
    controllers: [
        InventoryAreaController,
        InventoryAreaCountController,
        InventoryAreaItemController,
    ],
    providers: [
        InventoryAreaService,
        InventoryAreaCountService,
        InventoryAreaItemService,

        InventoryAreaBuilder,
        InventoryAreaCountBuilder,
        InventoryAreaItemBuilder,

        InventoryAreaValidator,
        InventoryAreaCountValidator,
        InventoryAreaItemValidator,

        InventoryAreaItemComposer,
        InventoryAreaChangeDetector,
        InventoryAreaItemChangeDetector,
        InventoryAreaCountChangeDetector,

        InventoryAreaTestUtil,
    ],
    exports: [
        InventoryAreaService,
        InventoryAreaCountService,
        InventoryAreaItemService,

        InventoryAreaTestUtil,
    ],
})
export class InventoryAreasModule {}
