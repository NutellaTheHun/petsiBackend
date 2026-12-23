import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { PaginatedResult } from '../../../common/dto/paginated-result';
import { ErrorResponseDto } from '../../../common/exceptions/error-response.dto';
import { createHttpTestApp } from '../../../test/http-test-app';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';

const P = `t${Date.now()}`;

/**
 * Named lookups are global: no `businessId` on the DTO, the row or the list
 * filter. Menu item size stands in for every named lookup.
 */
describe('menu item size (HTTP): a global named lookup', () => {
    let app: INestApplication;
    let repo: Repository<MenuItemSize>;
    const createdIds: number[] = [];

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        repo = module.get(getRepositoryToken(MenuItemSize));
        ({ app } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        if (createdIds.length) {
            await repo.delete(createdIds);
        }
        await app.close();
    });

    it('creates without a businessId, and the row has none', async () => {
        const res = await request(app.getHttpServer())
            .post('/menu-item-sizes')
            .send({ name: `${P}-size` })
            .expect(201);
        const body = res.body as MenuItemSize;
        createdIds.push(body.id);
        expect(body.name).toBe(`${P}-size`);
        expect(body).not.toHaveProperty('businessId');
    });

    it('rejects a sent businessId as an unknown property (400 INVALID_REQUEST)', async () => {
        const res = await request(app.getHttpServer())
            .post('/menu-item-sizes')
            .send({ name: `${P}-with-business`, businessId: 1 })
            .expect(400);
        const body = res.body as ErrorResponseDto;
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details).toEqual({ fields: ['businessId'] });
        expect(await repo.findOneBy({ name: `${P}-with-business` })).toBeNull();
    });

    it('takes no businessId list filter: the param is ignored', async () => {
        const res = await request(app.getHttpServer())
            .get('/menu-item-sizes')
            .query({ businessId: 9_999_999, limit: 0 })
            .expect(200);
        const body = res.body as PaginatedResult<MenuItemSize>;
        expect(body.items.map((row) => row.id)).toEqual(
            expect.arrayContaining(createdIds),
        );
    });
});
