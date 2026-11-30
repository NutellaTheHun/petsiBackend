import {
    CanActivate,
    ExecutionContext,
    INestApplication,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { RequestContextService } from '../../request-context/RequestContextService';
import { RoleGuard } from '../../roles/guards/role.guard';
import { ReportDefinitionDto } from '../dto/report-definition.dto';
import { ReportSchemaService } from '../services/report-schema.service';
import { ReportDefinitionController } from './report-definition.controller';
import { ReportDefinitionService } from '../services/report-definition.service';
import { ReportExecutionService } from '../services/report-execution.service';
import { ReportSchemaController } from './report-schema.controller';
import { AppRequest, JwtPayload } from '../../auth/utils/jwt-payload';
import { ReportSchemaDto } from '../dto/report-schema.dto';

const TEST_JWT_SECRET = 'report-ctrl-test-secret';

@Injectable()
class TestAuthGuard implements CanActivate {
    constructor(private readonly jwtService: JwtService) {}

    canActivate(context: ExecutionContext): boolean {
        const req = context.switchToHttp().getRequest<AppRequest>();
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) throw new UnauthorizedException();
        try {
            const payload = this.jwtService.verify<JwtPayload>(token, {
                secret: TEST_JWT_SECRET,
            });
            req.user = payload;
            return true;
        } catch {
            throw new UnauthorizedException();
        }
    }
}

const mockService = {
    create: jest.fn(),
    findAll: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue({ id: 1 }),
    update: jest.fn().mockResolvedValue({ id: 1 }),
    remove: jest.fn().mockResolvedValue(undefined),
};

const mockExecutionService = {
    execute: jest.fn().mockResolvedValue({
        reportId: 1,
        name: 'Test',
        generatedAt: new Date(),
        params: {},
        sections: [],
    }),
};

const mockSchemaService = {
    getSchema: jest.fn().mockReturnValue({
        entities: { orders: { label: 'Orders', fields: {} } },
    }),
};

describe('ReportDefinitionController (role enforcement)', () => {
    let app: INestApplication;
    let jwtService: JwtService;

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [JwtModule.register({ secret: TEST_JWT_SECRET })],
            controllers: [ReportDefinitionController, ReportSchemaController],
            providers: [
                { provide: ReportDefinitionService, useValue: mockService },
                {
                    provide: ReportExecutionService,
                    useValue: mockExecutionService,
                },
                { provide: ReportSchemaService, useValue: mockSchemaService },
                {
                    provide: RequestContextService,
                    useClass: TestRequestContextService,
                },
                TestAuthGuard,
                { provide: APP_GUARD, useClass: TestAuthGuard },
                { provide: APP_GUARD, useClass: RoleGuard },
                Reflector,
            ],
        }).compile();

        app = moduleRef.createNestApplication();
        await app.init();

        jwtService = moduleRef.get(JwtService);
    });

    afterAll(async () => {
        await app.close();
    });

    function token(roles: string[]): string {
        return jwtService.sign(
            {
                sub: 1,
                isOwner: false,
                locations: [{ locationId: 1, roles }],
            },
            { secret: TEST_JWT_SECRET },
        );
    }

    it('POST /reports/definitions returns 403 for staff JWT', async () => {
        mockService.create.mockResolvedValue({
            id: 1,
            name: 'test',
            visibility: 'management',
        });
        const dto: ReportDefinitionDto = {
            name: 'Test',
            visibility: 'management',
            showHeader: true,
            params: [],
            sections: [],
        };
        await request(app.getHttpServer())
            .post('/reports/definitions')
            .set('Authorization', `Bearer ${token(['staff'])}`)
            .send(dto)
            .expect(403);
    });

    it('PUT /reports/definitions/:id returns 403 for staff JWT', async () => {
        await request(app.getHttpServer())
            .put('/reports/definitions/1')
            .set('Authorization', `Bearer ${token(['staff'])}`)
            .send({ name: 'Updated' })
            .expect(403);
    });

    it('DELETE /reports/definitions/:id returns 403 for staff JWT', async () => {
        await request(app.getHttpServer())
            .delete('/reports/definitions/1')
            .set('Authorization', `Bearer ${token(['staff'])}`)
            .expect(403);
    });

    it('POST /reports/definitions returns 201 for manager JWT', async () => {
        mockService.create.mockResolvedValue({
            id: 2,
            name: 'Manager Report',
            visibility: 'management',
            showHeader: true,
            params: [],
            sections: [],
        });
        const dto: ReportDefinitionDto = {
            name: 'Manager Report',
            visibility: 'management',
            showHeader: true,
            params: [],
            sections: [],
        };
        await request(app.getHttpServer())
            .post('/reports/definitions')
            .set('Authorization', `Bearer ${token(['manager'])}`)
            .send(dto)
            .expect(201);
    });

    it('GET /reports/schema returns 403 for staff JWT', async () => {
        await request(app.getHttpServer())
            .get('/reports/schema')
            .set('Authorization', `Bearer ${token(['staff'])}`)
            .expect(403);
    });

    it('GET /reports/schema returns 200 with non-empty entity map for manager JWT', async () => {
        const res = await request(app.getHttpServer())
            .get('/reports/schema')
            .set('Authorization', `Bearer ${token(['manager'])}`)
            .expect(200);
        expect((res.body as ReportSchemaDto).entities).toBeDefined();
        expect(
            Object.keys((res.body as ReportSchemaDto).entities).length,
        ).toBeGreaterThan(0);
    });

    it('POST /reports/definitions/:id/execute returns 403 for staff JWT when service throws ForbiddenException', async () => {
        const { ForbiddenException } = await import('@nestjs/common');
        mockExecutionService.execute.mockRejectedValueOnce(
            new ForbiddenException(),
        );
        await request(app.getHttpServer())
            .post('/reports/definitions/1/execute')
            .set('Authorization', `Bearer ${token(['staff'])}`)
            .send({})
            .expect(403);
    });
});
