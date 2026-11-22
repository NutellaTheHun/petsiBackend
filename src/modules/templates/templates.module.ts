import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Business } from '../businesses/entities/business.entity';
import { MenuItem } from '../menu-items/entities/menu-item.entity';
import { MenuItemsModule } from '../menu-items/menu-items.module';
import { RequestContextModule } from '../request-context/request-context.module';
import { TemplateMenuItemBuilder } from './builders/template-menu-item.builder';
import { TemplateBuilder } from './builders/template.builder';
import { TemplateMenuItemController } from './controllers/template-menu-item.controller';
import { TemplateController } from './controllers/template.controller';
import { TemplateMenuItem } from './entities/template-menu-item.entity';
import { Template } from './entities/template.entity';
import { TemplateMenuItemService } from './services/template-menu-item.service';
import { TemplateService } from './services/template.service';
import { TemplateTestingUtil } from './utils/template-testing.util';
import { TemplateValidator } from './validators/template.validator';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            Template,
            TemplateMenuItem,
            MenuItem,
            Business,
        ]),
        MenuItemsModule,
        CacheModule.register(),
        RequestContextModule,
    ],
    controllers: [TemplateController, TemplateMenuItemController],
    providers: [
        TemplateService,
        TemplateMenuItemService,

        TemplateBuilder,
        TemplateMenuItemBuilder,

        TemplateValidator,

        TemplateTestingUtil,
    ],
    exports: [TemplateService, TemplateMenuItemService, TemplateTestingUtil],
})
export class TemplatesModule {}
