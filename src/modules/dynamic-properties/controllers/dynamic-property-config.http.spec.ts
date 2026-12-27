import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { ErrorResponseDto } from '../../../common/exceptions/error-response.dto';
import { createHttpTestApp } from '../../../test/http-test-app';
import {
    DynamicPropertyConfig,
    HolderEntityType,
    ValueType,
} from '../entities/dynamic-property-config.entity';
import { getDynamicPropertiesTestingModule } from '../utils/dynamic-properties-testing.module';
import { dynamicPropertyConfigToDto } from '../utils/entity-transformers/dynamic-property-config.dto.transformer';

const P = `t${Date.now()}`;

describe('dynamic property config controller (HTTP)', () => {
    let app: INestApplication;
    let repo: Repository<DynamicPropertyConfig>;
    let config: DynamicPropertyConfig;

    beforeAll(async () => {
        const module: TestingModule = await getDynamicPropertiesTestingModule();
        repo = module.get(getRepositoryToken(DynamicPropertyConfig));
        config = await repo.save(
            repo.create({
                holderEntityType: HolderEntityType.MenuItem,
                propertyName: `${P}-http-config`,
                valueType: ValueType.Filepath,
                valueEntityType: null,
            }),
        );

        ({ app } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        await repo.delete(config.id);
        await app.close();
    });

    it('rejects a PUT missing a nullable field as INVALID_REQUEST', async () => {
        const { holderCategoryId: _omitted, ...body } =
            dynamicPropertyConfigToDto(config);
        const res = await request(app.getHttpServer())
            .put(`/dynamic-property-configs/${config.id}`)
            .send(body)
            .expect(400);
        const err = res.body as ErrorResponseDto;
        expect(err.code).toBe('INVALID_REQUEST');
        expect(err.details).toEqual({ fields: ['holderCategoryId'] });
    });

    it('accepts the full PUT and returns the next version', async () => {
        const res = await request(app.getHttpServer())
            .put(`/dynamic-property-configs/${config.id}`)
            .send(
                dynamicPropertyConfigToDto(config, {
                    propertyName: `${P}-http-config-renamed`,
                }),
            )
            .expect(200);
        expect(res.body).toMatchObject({
            propertyName: `${P}-http-config-renamed`,
            version: config.version + 1,
        });
    });
});
