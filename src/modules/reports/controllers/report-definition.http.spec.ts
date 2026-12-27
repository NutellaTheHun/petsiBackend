import { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { Repository } from 'typeorm';
import { createHttpTestApp } from '../../../test/http-test-app';
import { ReportDefinition } from '../entities/report-definition.entity';
import { getReportsTestingModule } from '../reports-testing.module';
import { reportDefinitionToDto } from '../utils/entity-transformers/report-definition.dto.transformer';

const P = `t${Date.now()}`;

type ErrorBody = { code: string; details: { fields: string[] } };

describe('ReportDefinition PUT contract (HTTP)', () => {
    let app: INestApplication;
    let repo: Repository<ReportDefinition>;
    let definition: ReportDefinition;

    beforeAll(async () => {
        const module = await getReportsTestingModule();
        repo = module.get(getRepositoryToken(ReportDefinition));
        // not about access control
        ({ app } = await createHttpTestApp(module, { guards: false }));

        const created = await request(app.getHttpServer())
            .post('/reports/definitions')
            .send({
                name: `${P}-report`,
                visibility: 'staff',
                showHeader: true,
                params: [],
                sections: [],
                version: 42, // ignored on create
            });
        expect(created.status).toBe(201);
        definition = created.body as ReportDefinition;
        expect(definition.version).toBe(1);
    });

    afterAll(async () => {
        if (definition?.id) await repo.delete(definition.id);
        await app.close();
    });

    const put = (body: object) =>
        request(app.getHttpServer())
            .put(`/reports/definitions/${definition.id}`)
            .send(body);

    /** The stored definition as a full PUT body, with `overrides` applied. */
    const fullBody = async (overrides: Record<string, unknown> = {}) => {
        const stored = await repo.findOneOrFail({
            where: { id: definition.id },
        });
        return { ...reportDefinitionToDto(stored), ...overrides };
    };

    const stored = () => repo.findOneOrFail({ where: { id: definition.id } });

    it('a full PUT with the current version returns the next version', async () => {
        const before = await stored();
        const res = await put(await fullBody({ name: `${P}-renamed` }));
        expect(res.status).toBe(200);
        const body = res.body as ReportDefinition;
        expect(body.name).toBe(`${P}-renamed`);
        expect(body.version).toBe(before.version + 1);
    });

    it.each(['name', 'visibility', 'showHeader', 'params', 'sections'])(
        'a PUT missing %s is 400 INVALID_REQUEST and writes nothing',
        async (field) => {
            const before = await stored();
            const res = await put(await fullBody({ [field]: undefined }));
            expect(res.status).toBe(400);
            const body = res.body as ErrorBody;
            expect(body.code).toBe('INVALID_REQUEST');
            expect(body.details.fields).toContain(field);
            expect(await stored()).toEqual(before);
        },
    );

    it('a PUT without `version` is 400 INVALID_REQUEST and writes nothing', async () => {
        const before = await stored();
        const res = await put(
            await fullBody({ name: `${P}-no-version`, version: undefined }),
        );
        expect(res.status).toBe(400);
        const body = res.body as ErrorBody;
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details.fields).toContain('version');
        expect(await stored()).toEqual(before);
    });

    it('a PUT with a stale version is 409 VERSION_CONFLICT and writes nothing', async () => {
        const current = await fullBody();
        const first = await put({ ...current, name: `${P}-first-writer` });
        expect(first.status).toBe(200);
        const before = await stored();

        // a second writer still holding the old version
        const res = await put({ ...current, name: `${P}-second-writer` });
        expect(res.status).toBe(409);
        expect((res.body as ErrorBody).code).toBe('VERSION_CONFLICT');
        expect(await stored()).toEqual(before);
    });
});
