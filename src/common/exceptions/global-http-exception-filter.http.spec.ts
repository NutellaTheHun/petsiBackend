import { Business } from '../../modules/businesses/entities/business.entity';
import { seedBusiness } from '../../modules/businesses/utils/business-test.util';
import { HttpStatus, INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { EntityManager, QueryFailedError, Repository } from 'typeorm';
import { MenuItemCategory } from '../../modules/menu-items/entities/menu-item-category.entity';
import { MenuItem } from '../../modules/menu-items/entities/menu-item.entity';
import { MenuItemSize } from '../../modules/menu-items/entities/menu-item-size.entity';
import { MenuItemCategoryService } from '../../modules/menu-items/services/menu-item-category.service';
import { NamedLookupValidator } from '../base/named-lookup.validator';
import { AppHttpException } from './app-http-exception';
import { DatabaseError } from './database-error';
import { getMenuItemTestingModule } from '../../modules/menu-items/utils/menu-item-testing.module';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import {
    expectValidationErrorCode,
    ValidationErrorResponse,
} from '../validation/validation-error';
import { ErrorResponseDto } from './error-response.dto';
import {
    VERSION_CONFLICT_MESSAGE,
    VersionConflictException,
} from './version-conflict.exception';
import { createHttpTestApp, RecordingLogger } from '../../test/http-test-app';
import { TestRequestContextService } from '../../test/mocks/test-request-context.service';

const P = `t${Date.now()}`;

const bodyOf = (res: request.Response) => res.body as ErrorResponseDto;
const validationErrorsOf = (res: request.Response) =>
    (res.body as { details: { validationErrors: ValidationErrorResponse } })
        .details.validationErrors;

describe('error envelope + request id (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();

        // Exercises the error envelope, not access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('returns an X-Request-Id header on a successful request', async () => {
        const res = await request(app.getHttpServer())
            .get('/menu-item-categories')
            .expect(200);

        expect(res.headers['x-request-id']).toEqual(expect.any(String));
        expect(res.headers['x-request-id'].length).toBeGreaterThan(0);
    });

    it('returns the header on an error and puts the same id in the envelope', async () => {
        const res = await request(app.getHttpServer())
            .get('/menu-item-categories/9999999')
            .expect(404);

        const requestId = res.headers['x-request-id'];
        expect(requestId).toEqual(expect.any(String));
        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                statusCode: 404,
                timestamp: expect.any(String),
                path: '/menu-item-categories/9999999',
                requestId,
            }),
        );
        expect(res.body).toHaveProperty('message');
    });

    it('echoes a client-supplied x-request-id in the header and error body', async () => {
        const clientId = `${P}-client-id`;

        const ok = await request(app.getHttpServer())
            .get('/menu-item-categories')
            .set('x-request-id', clientId)
            .expect(200);
        expect(ok.headers['x-request-id']).toBe(clientId);

        const err = await request(app.getHttpServer())
            .get('/menu-item-categories/9999999')
            .set('x-request-id', clientId)
            .expect(404);
        expect(err.headers['x-request-id']).toBe(clientId);
        expect(bodyOf(err).requestId).toBe(clientId);
    });

    it('generates a distinct id per request when none is supplied', async () => {
        const a = await request(app.getHttpServer()).get(
            '/menu-item-categories',
        );
        const b = await request(app.getHttpServer()).get(
            '/menu-item-categories',
        );
        expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
    });
});

describe('database and server error mapping (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;
    let categoryRepo: Repository<MenuItemCategory>;
    let categoryService: MenuItemCategoryService;
    let business: Business;
    let existingCategory: MenuItemCategory;
    const userId = 4242;

    const forbiddenBodyContent = [
        'databaseError',
        'originalError',
        'detail',
        'SELECT',
        'secret',
    ];

    function expectNoInternals(body: unknown) {
        const serialized = JSON.stringify(body);
        for (const fragment of forbiddenBodyContent) {
            expect(serialized).not.toContain(fragment);
        }
    }

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        categoryService = module.get(MenuItemCategoryService);
        const requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        requestContext.setContext({ userId });
        business = await seedBusiness(
            categoryRepo.manager.getRepository(Business),
            P,
        );
        existingCategory = await categoryRepo.save({
            businessId: business.id,
            name: `${P}-taken`,
        });

        // Exercises the error envelope, not access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        await categoryRepo.delete(existingCategory.id);
        await categoryRepo.manager.getRepository(Business).delete(business.id);
        await app.close();
    });

    beforeEach(() => logger.clear());
    afterEach(() => jest.restoreAllMocks());

    it('maps a unique violation that slipped past the validator to 409 ALREADY_EXISTS', async () => {
        // Simulates the race where a concurrent request inserted the name after validation
        jest.spyOn(
            NamedLookupValidator.prototype,
            'validate',
        ).mockResolvedValueOnce(null);

        const res = await request(app.getHttpServer())
            .post('/menu-item-categories')
            .send({ name: `${P}-taken`, businessId: business.id })
            .expect(409);

        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                statusCode: 409,
                code: 'ALREADY_EXISTS',
                requestId: res.headers['x-request-id'],
            }),
        );
        expect(bodyOf(res).details).toBeUndefined();
        expectNoInternals(res.body);
        expect(JSON.stringify(res.body)).not.toContain(`${P}-taken`);

        expect(logger.logs).toHaveLength(1);
        expect(logger.logs[0].level).toBe('info');
        expect(logger.logs[0].payload).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                requestId: res.headers['x-request-id'],
                method: 'POST',
                route: '/menu-item-categories',
                userId,
                constraint: expect.any(String),
            }),
        );
        expect(JSON.stringify(logger.logs[0].payload)).not.toContain(
            `${P}-taken`,
        );
    });

    it('maps a foreign-key violation to 409 REFERENCE_CONFLICT', async () => {
        // Simulates a referenced row deleted between resolution and save
        jest.spyOn(
            categoryService as any,
            'createEntity',
        ).mockImplementationOnce(async (_dto: unknown, manager: unknown) => {
            const em = manager as EntityManager;
            return em.save(
                em.create(MenuItem, {
                    businessId: business.id,
                    name: `${P}-orphan`,
                    category: { id: 9_999_999 },
                }),
            );
        });

        const res = await request(app.getHttpServer())
            .post('/menu-item-categories')
            .send({ name: `${P}-fk`, businessId: business.id })
            .expect(409);

        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                statusCode: 409,
                code: 'REFERENCE_CONFLICT',
                requestId: res.headers['x-request-id'],
            }),
        );
        expect(bodyOf(res).details).toBeUndefined();
        expectNoInternals(res.body);

        expect(logger.logs).toHaveLength(1);
        expect(logger.logs[0].level).toBe('warn');
        expect(logger.logs[0].payload).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                requestId: res.headers['x-request-id'],
                constraint: expect.any(String),
                table: expect.any(String),
            }),
        );
    });

    it('masks an unexpected Error as 500 INTERNAL_ERROR and logs it with a stack', async () => {
        jest.spyOn(categoryService, 'findOne').mockRejectedValueOnce(
            new Error('secret internal failure'),
        );

        const res = await request(app.getHttpServer())
            .get('/menu-item-categories/12345')
            .expect(500);

        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                statusCode: 500,
                code: 'INTERNAL_ERROR',
                requestId: res.headers['x-request-id'],
            }),
        );
        expect(bodyOf(res).details).toBeUndefined();
        expectNoInternals(res.body);

        expect(logger.logs).toHaveLength(1);
        const entry = logger.logs[0];
        expect(entry.level).toBe('error');
        expect(entry.payload).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                source: 'server',
                requestId: res.headers['x-request-id'],
                method: 'GET',
                route: '/menu-item-categories/:id',
                userId,
                err: expect.objectContaining<Record<string, unknown>>({
                    message: 'secret internal failure',
                    stack: expect.stringContaining('secret internal failure'),
                }),
            }),
        );
    });

    it('masks an unclassified database error and logs its Postgres code and detail', async () => {
        const queryError = new QueryFailedError(
            'SELECT secret FROM nowhere',
            ['secret-param'],
            {
                code: '42P01',
                detail: 'secret pg detail',
                message: 'relation "nowhere" does not exist',
            } as any,
        );
        jest.spyOn(categoryService, 'findOne').mockRejectedValueOnce(
            DatabaseError.fromTypeOrmError(queryError),
        );

        const res = await request(app.getHttpServer())
            .get('/menu-item-categories/12346')
            .expect(500);

        expect(bodyOf(res).code).toBe('INTERNAL_ERROR');
        expect(bodyOf(res).details).toBeUndefined();
        expectNoInternals(res.body);

        expect(logger.logs).toHaveLength(1);
        expect(logger.logs[0].level).toBe('error');
        expect(logger.logs[0].payload).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                pgCode: '42P01',
                pgDetail: 'secret pg detail',
                err: expect.objectContaining<Record<string, unknown>>({
                    stack: expect.any(String),
                }),
            }),
        );
        // SQL parameters are request values and must not be logged
        expect(JSON.stringify(logger.logs[0].payload)).not.toContain(
            'secret-param',
        );
    });

    it('masks the message of a 5xx HttpException', async () => {
        jest.spyOn(categoryService, 'findOne').mockRejectedValueOnce(
            new AppHttpException(
                'secret config missing',
                HttpStatus.INTERNAL_SERVER_ERROR,
                'X',
                { secret: 1 },
            ),
        );

        const res = await request(app.getHttpServer())
            .get('/menu-item-categories/12347')
            .expect(500);

        expect(bodyOf(res).code).toBe('INTERNAL_ERROR');
        expect(bodyOf(res).details).toBeUndefined();
        expectNoInternals(res.body);
        expect(logger.logs).toHaveLength(1);
        expect(logger.logs[0].level).toBe('error');
    });

    it('maps a version conflict to 409 VERSION_CONFLICT without logging, like other 4xx', async () => {
        jest.spyOn(categoryService, 'update').mockRejectedValueOnce(
            new VersionConflictException(),
        );

        const res = await request(app.getHttpServer())
            .put(`/menu-item-categories/${existingCategory.id}`)
            .send({
                name: `${P}-conflict`,
                businessId: business.id,
                version: 1,
            })
            .expect(409);

        expect(res.body).toEqual<Record<string, unknown>>({
            statusCode: 409,
            timestamp: expect.any(String),
            path: `/menu-item-categories/${existingCategory.id}`,
            requestId: res.headers['x-request-id'],
            message: VERSION_CONFLICT_MESSAGE,
            code: 'VERSION_CONFLICT',
        });
        expect(logger.logs).toHaveLength(0);
    });

    it('returns 404 without logging when updating a missing id', async () => {
        const res = await request(app.getHttpServer())
            .put('/menu-item-categories/9999999')
            .send({
                name: `${P}-missing`,
                businessId: business.id,
                version: 1,
            })
            .expect(404);

        expect(bodyOf(res).requestId).toBe(res.headers['x-request-id']);
        expectNoInternals(res.body);
        expect(logger.logs).toHaveLength(0);
    });

    it('does not log a 404 from findOne', async () => {
        const res = await request(app.getHttpServer())
            .get('/menu-item-categories/9999999')
            .expect(404);

        expectNoInternals(res.body);
        expect(logger.logs).toHaveLength(0);
    });
});

describe('business validation logging (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let business: Business;
    let existingCategory: MenuItemCategory;
    let size: MenuItemSize;
    let singleItem: MenuItem;
    const userId = 4343;

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        const requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        requestContext.setContext({ userId });
        business = await seedBusiness(
            categoryRepo.manager.getRepository(Business),
            P,
        );
        existingCategory = await categoryRepo.save({
            businessId: business.id,
            name: `${P}-bv-taken`,
        });
        size = await sizeRepo.save({
            businessId: business.id,
            name: `${P}-bv-size`,
        });
        singleItem = await module
            .get<Repository<MenuItem>>(getRepositoryToken(MenuItem))
            .save({
                businessId: business.id,
                name: `${P}-bv-single`,
                type: 'single',
                sizes: [size],
            });

        // Exercises the error envelope, not access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        await app
            .get<Repository<MenuItem>>(getRepositoryToken(MenuItem))
            .delete(singleItem.id);
        await sizeRepo.delete(size.id);
        await categoryRepo.delete(existingCategory.id);
        await categoryRepo.manager.getRepository(Business).delete(business.id);
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('returns REFERENCE_NOT_FOUND for a missing reference and logs it once with the id', async () => {
        const res = await request(app.getHttpServer())
            .post('/menu-items')
            .send({
                businessId: business.id,
                name: `${P}-bv-item`,
                type: 'single',
                categoryId: 9_999_999,
                sizeIds: [size.id],
                variableMaxAmount: null,
                containerMenuItems: [],
                dynamicProperties: [],
            })
            .expect(400);

        expect(res.body).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                statusCode: 400,
                code: 'VALIDATION_ERROR',
                requestId: res.headers['x-request-id'],
            }),
        );
        expectValidationErrorCode(
            validationErrorsOf(res),
            [],
            'REFERENCE_NOT_FOUND',
        );
        expect(validationErrorsOf(res).errorPayload).toContainEqual<
            Record<string, unknown>
        >({
            errorCode: 'REFERENCE_NOT_FOUND',
            fields: ['category'],
        });
        // log-only context never reaches the client
        expect(JSON.stringify(res.body)).not.toContain('logContext');
        expect(JSON.stringify(res.body)).not.toContain('9999999');

        expect(logger.logs).toHaveLength(1);
        const entry = logger.logs[0];
        expect(entry.level).toBe('warn');
        expect(entry.payload).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                source: 'business',
                requestId: res.headers['x-request-id'],
                method: 'POST',
                route: '/menu-items',
                userId,
                errors: [
                    {
                        path: '',
                        code: 'REFERENCE_NOT_FOUND',
                        fields: ['category'],
                        value: 9_999_999,
                    },
                ],
            }),
        );
        expect(JSON.stringify(entry.payload)).not.toContain(`${P}-bv-item`);
    });

    it('logs nested anomalies with prop[index] path segments', async () => {
        const res = await request(app.getHttpServer())
            .post('/menu-items')
            .send({
                businessId: business.id,
                name: `${P}-bv-container`,
                type: 'container',
                categoryId: null,
                sizeIds: [size.id],
                variableMaxAmount: null,
                dynamicProperties: [],
                containerMenuItems: [
                    {
                        containedMenuItemId: 9_999_999,
                        containedItemSizeId: size.id,
                        quantity: 1,
                        parentItemSizeId: size.id,
                    },
                ],
            })
            .expect(400);

        expectValidationErrorCode(
            validationErrorsOf(res),
            [{ prop: 'containerMenuItems', index: 0 }],
            'REFERENCE_NOT_FOUND',
        );
        expect(JSON.stringify(res.body)).not.toContain('9999999');

        expect(logger.logs).toHaveLength(1);
        expect(
            (logger.logs[0].payload as { errors: unknown[] }).errors,
        ).toContainEqual<Record<string, unknown>>({
            path: 'containerMenuItems[0]',
            code: 'REFERENCE_NOT_FOUND',
            fields: ['containedMenuItem'],
            value: 9_999_999,
        });
    });

    it('does not log an error the user can fix (ALREADY_EXISTS)', async () => {
        const res = await request(app.getHttpServer())
            .post('/menu-item-categories')
            .send({ name: `${P}-bv-taken`, businessId: business.id })
            .expect(400);

        expect(bodyOf(res).code).toBe('VALIDATION_ERROR');
        expectValidationErrorCode(
            validationErrorsOf(res),
            [],
            'ALREADY_EXISTS',
        );
        expect(logger.logs).toHaveLength(0);
    });

    it('logs one warn for an INCONSISTENT_STATE anomaly', async () => {
        // containers on a non-container menu item: the frontend assembled an inconsistent payload
        const res = await request(app.getHttpServer())
            .post('/menu-items')
            .send({
                businessId: business.id,
                name: `${P}-bv-not-a-container`,
                type: 'single',
                categoryId: null,
                sizeIds: [size.id],
                variableMaxAmount: null,
                dynamicProperties: [],
                containerMenuItems: [
                    {
                        containedMenuItemId: singleItem.id,
                        containedItemSizeId: size.id,
                        quantity: 1,
                        parentItemSizeId: size.id,
                    },
                ],
            })
            .expect(400);

        expect(bodyOf(res).code).toBe('VALIDATION_ERROR');
        expect(validationErrorsOf(res).errorPayload).toEqual([
            { errorCode: 'INCONSISTENT_STATE', fields: ['type'] },
        ]);

        expect(logger.logs).toHaveLength(1);
        expect(logger.logs[0].level).toBe('warn');
        expect(logger.logs[0].payload).toEqual(
            expect.objectContaining<Record<string, unknown>>({
                source: 'business',
                errors: [
                    { path: '', code: 'INCONSISTENT_STATE', fields: ['type'] },
                ],
            }),
        );
    });

    it('does not log an OUT_OF_RANGE error the DTO lets through', async () => {
        // quantity passes the DTO (positive) but must equal the container's variableMaxAmount
        const res = await request(app.getHttpServer())
            .post('/menu-items')
            .send({
                businessId: business.id,
                name: `${P}-bv-variable-container`,
                type: 'container',
                categoryId: null,
                sizeIds: [size.id],
                variableMaxAmount: 2,
                dynamicProperties: [],
                containerMenuItems: [
                    {
                        containedMenuItemId: singleItem.id,
                        containedItemSizeId: size.id,
                        quantity: 1,
                        parentItemSizeId: size.id,
                    },
                ],
            })
            .expect(400);

        expect(bodyOf(res).code).toBe('VALIDATION_ERROR');
        expectValidationErrorCode(
            validationErrorsOf(res),
            [{ prop: 'containerMenuItems', index: 0 }],
            'OUT_OF_RANGE',
        );
        expect(logger.logs).toHaveLength(0);
    });
});
