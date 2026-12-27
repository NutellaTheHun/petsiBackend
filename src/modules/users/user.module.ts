import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TypeORMPostgresTestingModule } from '../../infrastructure/database/typeorm/configs/TypeORMPostgresTesting';
import { Role } from '../roles/entities/role.entity';
import { RequestContextModule } from '../request-context/request-context.module';
import { UserController } from './controllers/user.controller';
import { User } from './entities/user.entities';
import { UserService } from './services/user.service';
import { UserTestUtil } from './utils/user-test.util';
import { UserValidator } from './validators/user.validator';

@Module({
    imports: [
        TypeORMPostgresTestingModule([]),
        TypeOrmModule.forFeature([User, Role]),
        CacheModule.register(),
        RequestContextModule,
    ],
    controllers: [UserController],
    providers: [UserService, UserValidator, UserTestUtil],
    exports: [UserService, UserTestUtil, TypeOrmModule],
})
export class UserModule {}
