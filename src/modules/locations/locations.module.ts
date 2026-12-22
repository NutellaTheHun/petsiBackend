import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Business } from '../businesses/entities/business.entity';
import { RequestContextModule } from '../request-context/request-context.module';
import { Role } from '../roles/entities/role.entity';
import { RoleModule } from '../roles/role.module';
import { User } from '../users/entities/user.entities';
import { UserModule } from '../users/user.module';
import { LocationController } from './controllers/location.controller';
import { Location } from './entities/location.entity';
import { LocationService } from './services/location.service';
import { LocationTestUtil } from './utils/location-test.util';
import { LocationValidator } from './validators/location.validator';

@Module({
    imports: [
        TypeOrmModule.forFeature([Location, Business, User, Role]),
        UserModule,
        RoleModule,
        CacheModule.register(),
        RequestContextModule,
    ],
    controllers: [LocationController],
    providers: [LocationService, LocationValidator, LocationTestUtil],
    exports: [LocationService, LocationTestUtil, TypeOrmModule],
})
export class LocationsModule {}
