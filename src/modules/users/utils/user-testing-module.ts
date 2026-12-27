import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TypeORMPostgresTestingModule } from '../../../infrastructure/database/typeorm/configs/TypeORMPostgresTesting';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Role } from '../../roles/entities/role.entity';
import { RequestContextModule } from '../../request-context/request-context.module';
import { RequestContextService } from '../../request-context/RequestContextService';
import { UserController } from '../controllers/user.controller';
import { User } from '../entities/user.entities';
import { UserService } from '../services/user.service';
import { UserModule } from '../user.module';

export async function getUserTestingModule(opts?: {
    userServiceClass?: new (...args: any[]) => UserService;
}): Promise<TestingModule> {
    return await Test.createTestingModule({
        imports: [
            ConfigModule.forRoot({ isGlobal: true }),
            TypeORMPostgresTestingModule([User, Role]),
            TypeOrmModule.forFeature([User, Role]),
            UserModule,
            RequestContextModule,
            CacheModule.register(),
            LoggerModule.forRoot({
                pinoHttp: {
                    level: 'warn',
                    transport: { target: 'pino-pretty' },
                },
            }),
        ],
        controllers: [UserController],
        providers: [],
    })
        .overrideProvider(RequestContextService)
        .useClass(TestRequestContextService)
        .overrideProvider(UserService)
        .useClass(opts?.userServiceClass || UserService)
        .compile();
}
