import { CacheModule, CACHE_MANAGER } from '@nestjs/cache-manager';
import {
    Controller,
    INestApplication,
    Inject,
    Injectable,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
    getRepositoryToken,
    InjectRepository,
    TypeOrmModule,
} from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import { LoggerModule, PinoLogger } from 'nestjs-pino';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { TypeORMPostgresTestingModule } from '../../infrastructure/database/typeorm/configs/TypeORMPostgresTesting';
import {
    InventoryArea,
    InventoryAreaEntity,
} from '../../modules/inventory-areas/entities/inventory-area.entity';
import { InventoryAreasModule } from '../../modules/inventory-areas/inventory-areas.module';
import { InventoryItemsModule } from '../../modules/inventory-items/inventory-items.module';
import { RequestContextModule } from '../../modules/request-context/request-context.module';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { ROLE_ADMIN } from '../../modules/roles/utils/constants';
import { createHttpTestApp } from '../../test/http-test-app';
import { TestRequestContextService } from '../../test/mocks/test-request-context.service';
import { TestUser } from '../../test/test-user-guard';
import { PaginatedResult } from '../dto/paginated-result';
import { ReadControllerBase } from './read-controller.base';
import { ReadServiceBase } from './read-service.base';

const P = `t${Date.now()}`;

/** A read-only service over a real table. */
@Injectable()
class ProbeAreaReadService extends ReadServiceBase<InventoryAreaEntity> {
    constructor(
        @InjectRepository(InventoryArea) repo: Repository<InventoryArea>,
        requestContextService: RequestContextService,
    ) {
        super(repo, `${P}-ProbeAreaReadService`, requestContextService);
    }
}

/** Read-only controller that opts out of caching (the child-controller shape). */
@Controller('read-probe/uncached')
class UncachedProbeController extends ReadControllerBase<InventoryAreaEntity> {
    constructor(
        service: ProbeAreaReadService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        requestContextService: RequestContextService,
        logger: PinoLogger,
    ) {
        super(
            service,
            cacheManager,
            'UncachedProbeController',
            requestContextService,
            logger,
        );
    }

    protected cachesReads(): boolean {
        return false;
    }
}

/** Read-only controller on the default (cached) setting. */
@Controller('read-probe/cached')
class CachedProbeController extends ReadControllerBase<InventoryAreaEntity> {
    constructor(
        service: ProbeAreaReadService,
        @Inject(CACHE_MANAGER) cacheManager: Cache,
        requestContextService: RequestContextService,
        logger: PinoLogger,
    ) {
        super(
            service,
            cacheManager,
            'CachedProbeController',
            requestContextService,
            logger,
        );
    }
}

describe('read-only bases (HTTP)', () => {
    let app: INestApplication;
    let areaRepo: Repository<InventoryArea>;
    let area: InventoryArea;
    let currentUser: TestUser | undefined;

    const admin = (): TestUser => ({ roles: [ROLE_ADMIN] });

    beforeAll(async () => {
        const module = await Test.createTestingModule({
            imports: [
                ConfigModule.forRoot({ isGlobal: true }),
                TypeORMPostgresTestingModule([]),
                TypeOrmModule.forFeature([InventoryArea]),
                InventoryItemsModule,
                InventoryAreasModule,
                RequestContextModule,
                CacheModule.register(),
                LoggerModule.forRoot({
                    pinoHttp: {
                        level: 'warn',
                        transport: { target: 'pino-pretty' },
                    },
                }),
            ],
            controllers: [UncachedProbeController, CachedProbeController],
            providers: [ProbeAreaReadService],
        })
            .overrideProvider(RequestContextService)
            .useClass(TestRequestContextService)
            .compile();

        areaRepo = module.get(getRepositoryToken(InventoryArea));
        area = await areaRepo.save(areaRepo.create({ name: `${P}-area` }));

        ({ app } = await createHttpTestApp(module, {
            user: () => currentUser,
        }));
    });

    afterAll(async () => {
        await areaRepo.delete(area.id);
        await app.close();
    });

    beforeEach(() => {
        currentUser = admin();
    });

    it('lists and gets by id', async () => {
        const list = await request(app.getHttpServer())
            .get('/read-probe/uncached')
            .query({ limit: 1000, filters: [] })
            .expect(200);
        const items = (list.body as PaginatedResult<InventoryArea>).items;
        expect(items.map((a) => a.id)).toContain(area.id);

        const one = await request(app.getHttpServer())
            .get(`/read-probe/uncached/${area.id}`)
            .expect(200);
        expect((one.body as InventoryArea).name).toBe(`${P}-area`);
    });

    it('exposes no create, update or delete routes', async () => {
        await request(app.getHttpServer())
            .post('/read-probe/uncached')
            .send({ name: 'x' })
            .expect(404);
        await request(app.getHttpServer())
            .put(`/read-probe/uncached/${area.id}`)
            .send({ name: 'x' })
            .expect(404);
        await request(app.getHttpServer())
            .delete(`/read-probe/uncached/${area.id}`)
            .expect(404);
        expect(await areaRepo.findOneBy({ id: area.id })).not.toBeNull();
    });

    describe('caching', () => {
        afterEach(async () => {
            await areaRepo.update(area.id, { name: `${P}-area` });
        });

        it('an opted-out controller reflects a write made elsewhere straight away', async () => {
            await request(app.getHttpServer())
                .get(`/read-probe/uncached/${area.id}`)
                .expect(200);
            await request(app.getHttpServer())
                .get('/read-probe/uncached')
                .query({ limit: 1000 })
                .expect(200);

            await areaRepo.update(area.id, { name: `${P}-renamed` });

            const one = await request(app.getHttpServer())
                .get(`/read-probe/uncached/${area.id}`)
                .expect(200);
            expect((one.body as InventoryArea).name).toBe(`${P}-renamed`);

            const list = await request(app.getHttpServer())
                .get('/read-probe/uncached')
                .query({ limit: 1000 })
                .expect(200);
            const listed = (
                list.body as PaginatedResult<InventoryArea>
            ).items.find((a) => a.id === area.id);
            expect(listed?.name).toBe(`${P}-renamed`);
        });

        it('a default controller still serves its cached read', async () => {
            await request(app.getHttpServer())
                .get(`/read-probe/cached/${area.id}`)
                .expect(200);

            await areaRepo.update(area.id, { name: `${P}-renamed` });

            const one = await request(app.getHttpServer())
                .get(`/read-probe/cached/${area.id}`)
                .expect(200);
            expect((one.body as InventoryArea).name).toBe(`${P}-area`);
        });
    });
});
