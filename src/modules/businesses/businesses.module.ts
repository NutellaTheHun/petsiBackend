import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RequestContextModule } from '../request-context/request-context.module';
import { BusinessController } from './controllers/business.controller';
import { Business } from './entities/business.entity';
import { BusinessService } from './services/business.service';
import { BusinessChangeDetector } from './utils/change-detectors/business.change-detector';
import { BusinessValidator } from './validators/business.validator';

@Module({
    imports: [
        TypeOrmModule.forFeature([Business]),
        CacheModule.register(),
        RequestContextModule,
    ],
    controllers: [BusinessController],
    providers: [BusinessService, BusinessValidator, BusinessChangeDetector],
    exports: [BusinessService, TypeOrmModule],
})
export class BusinessesModule {}
