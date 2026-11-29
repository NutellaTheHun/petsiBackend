import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Business } from '../businesses/entities/business.entity';
import { MenuItem } from '../menu-items/entities/menu-item.entity';
import { MenuItemsModule } from '../menu-items/menu-items.module';
import { RequestContextModule } from '../request-context/request-context.module';
import { LabelTypeController } from './controllers/label-type.controller';
import { LabelController } from './controllers/label.controller';
import { LabelType } from './entities/label-type.entity';
import { Label } from './entities/label.entity';
import { LabelTypeService } from './services/label-type.service';
import { LabelService } from './services/label.service';
import { LabelTestingUtil } from './utils/label-testing.util';
import { LabelTypeValidator } from './validators/label-type.validator';
import { LabelValidator } from './validators/label.validator';

@Module({
    imports: [
        TypeOrmModule.forFeature([Business, Label, LabelType, MenuItem]),
        MenuItemsModule,
        CacheModule.register(),
        RequestContextModule,
    ],

    controllers: [LabelController, LabelTypeController],

    providers: [
        LabelService,
        LabelTypeService,

        LabelValidator,
        LabelTypeValidator,

        LabelTestingUtil,
    ],

    exports: [LabelService, LabelTypeService, LabelTestingUtil],
})
export class LabelsModule {}
