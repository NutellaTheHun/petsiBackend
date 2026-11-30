import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    ValidationErrorResponse,
} from '../../../common/validation/validation-error';
import {
    createHttpTestApp,
    RecordingLogger,
} from '../../../test/http-test-app';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { TemplateMenuItem } from '../entities/template-menu-item.entity';
import { Template } from '../entities/template.entity';
import { getTemplateTestingModule } from '../utils/template-testing.module';
import { TemplateTestingUtil } from '../utils/template-testing.util';

const P = `t${Date.now()}`;

/**
 * Template items over HTTP: the template item row DTO shape, the index-keyed
 * error tree (and its logged path), and the read-only, uncached template item
 * routes.
 */
describe('template template-menu-items (HTTP)', () => {
    let app: INestApplication;
    let logger: RecordingLogger;

    let templateRepo: Repository<Template>;
    let templateItemRepo: Repository<TemplateMenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let itemRepo: Repository<MenuItem>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let seeded: Awaited<
        ReturnType<TemplateTestingUtil['seedTemplateMenuItems']>
    >;
    const createdTemplateIds: number[] = [];

    async function postTemplate(name: string, templateMenuItems: object[]) {
        const res = await request(app.getHttpServer())
            .post('/templates')
            .send({ businessId: business.id, name, templateMenuItems });
        if (res.status === 201) {
            createdTemplateIds.push((res.body as Template).id);
        }
        return res;
    }

    const itemsOf = (templateId: number) =>
        templateItemRepo.find({
            where: { parentTemplate: { id: templateId } },
            relations: ['menuItem'],
            order: { id: 'ASC' },
        });

    const echo = (t: TemplateMenuItem) => ({
        id: t.id,
        displayName: t.displayName,
        menuItemId: t.menuItem.id,
        tablePosIndex: t.tablePosIndex,
    });

    function validationErrors(res: request.Response): ValidationErrorResponse {
        return (
            res.body as {
                details: { validationErrors: ValidationErrorResponse };
            }
        ).details.validationErrors;
    }

    beforeAll(async () => {
        const module: TestingModule = await getTemplateTestingModule();
        const testingUtil = module.get(TemplateTestingUtil);

        templateRepo = module.get(getRepositoryToken(Template));
        templateItemRepo = module.get(getRepositoryToken(TemplateMenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        itemRepo = module.get(getRepositoryToken(MenuItem));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        seeded = await testingUtil.seedTemplateMenuItems(P, business.id);

        // not about access control
        ({ app, logger } = await createHttpTestApp(module, { guards: false }));
    });

    afterAll(async () => {
        if (createdTemplateIds.length) {
            await templateRepo.delete(createdTemplateIds);
        }
        await templateItemRepo.delete(
            seeded.templateMenuItems.map((t) => t.id),
        );
        await templateRepo.delete(seeded.templates.map((t) => t.id));
        await itemRepo.delete(
            [
                ...seeded.singleItems,
                ...seeded.fixedContainerItems,
                ...seeded.varContainerItems,
            ].map((i) => i.id),
        );
        await sizeRepo.delete(seeded.sizes.map((s) => s.id));
        await categoryRepo.delete(seeded.categories.map((c) => c.id));
        await businessRepo.delete(business.id);
        await app.close();
    });

    beforeEach(() => logger.clear());

    it('accepts swagger-shaped rows: create without ids, then update by id and add', async () => {
        const created = await postTemplate(`${P}-shape-template`, [
            {
                displayName: `${P}-shape-a`,
                menuItemId: seeded.singleItems[0].id,
                tablePosIndex: 1,
            },
            {
                displayName: `${P}-shape-b`,
                menuItemId: seeded.singleItems[1].id,
                tablePosIndex: 2,
            },
        ]);
        expect(created.status).toBe(201);
        const template = created.body as Template;
        const [first] = await itemsOf(template.id);

        const res = await request(app.getHttpServer())
            .put(`/templates/${template.id}`)
            .send({
                businessId: template.businessId,
                version: template.version,
                name: template.name,
                templateMenuItems: [
                    { ...echo(first), displayName: `${P}-shape-a-renamed` },
                    {
                        displayName: `${P}-shape-c`,
                        menuItemId: seeded.singleItems[2].id,
                        tablePosIndex: 3,
                    },
                ],
            });
        expect(res.status).toBe(200);
        const stored = await itemsOf(template.id);
        expect(stored).toHaveLength(2);
        expect(stored.find((t) => t.id === first.id)?.displayName).toBe(
            `${P}-shape-a-renamed`,
        );
    });

    it('a row missing a required field is 400 INVALID_REQUEST', async () => {
        const res = await postTemplate(`${P}-missing-field`, [
            {
                displayName: `${P}-ok`,
                menuItemId: seeded.singleItems[0].id,
                tablePosIndex: 1,
            },
            { displayName: `${P}-no-menu-item`, tablePosIndex: 2 },
        ]);
        expect(res.status).toBe(400);
        const body = res.body as {
            code: string;
            details: { fields: string[] };
        };
        expect(body.code).toBe('INVALID_REQUEST');
        expect(body.details.fields).toContain('templateMenuItems.1.menuItemId');
    });

    it('returns the index-keyed error tree and logs the db id of an existing row', async () => {
        const template = seeded.templates[0];
        const current = await itemsOf(template.id);
        expect(current).toHaveLength(3);
        const [foreign] = await itemsOf(seeded.templates[1].id);

        const res = await request(app.getHttpServer())
            .put(`/templates/${template.id}`)
            .send({
                businessId: template.businessId,
                version: template.version,
                name: template.name,
                templateMenuItems: [
                    echo(current[0]),
                    { ...echo(current[1]), tablePosIndex: 0 },
                    // belongs to template B
                    {
                        ...echo(foreign),
                        displayName: `${P}-foreign-echo`,
                        tablePosIndex: 900,
                    },
                ],
            });

        expect(res.status).toBe(400);
        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
        const errors = validationErrors(res);
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', index: 1 }],
            createValidationErrorPayload('OUT_OF_RANGE', undefined, [
                'tablePosIndex',
            ]),
        );
        expectValidationErrorPayload(
            errors,
            [{ prop: 'templateMenuItems', index: 2 }],
            createValidationErrorPayload('INVALID_REFERENCE', undefined, [
                'id',
            ]),
        );
        // the response identifies rows by index only, never by db id
        const entries = errors.nestedErrors?.templateMenuItems ?? [];
        expect(entries.map((e) => e.index)).toEqual([1, 2]);
        expect(entries.every((e) => e.id === undefined)).toBe(true);
        expect(JSON.stringify(res.body)).not.toContain(`"id":${current[1].id}`);

        // OUT_OF_RANGE is user-caused (not logged); INVALID_REFERENCE is
        // logged, with the row's index and the db id it carried
        const warns = logger.logs.filter((l) => l.level === 'warn');
        expect(warns).toHaveLength(1);
        expect(warns[0].payload).toEqual(
            expect.objectContaining({
                source: 'business',
                errors: [
                    expect.objectContaining({
                        path: `templateMenuItems[2](id=${foreign.id})`,
                        code: 'INVALID_REFERENCE',
                    }),
                ],
            }),
        );

        // nothing was written
        expect(await itemsOf(template.id)).toEqual(current);
    });

    it.each([
        ['post', '/template-menu-items'],
        ['put', '/template-menu-items/:id'],
        ['delete', '/template-menu-items/:id'],
    ] as const)('template item %s %s is 404', async (method, path) => {
        const item = seeded.templateMenuItems[6];
        const res = await request(app.getHttpServer())
            [method](path.replace(':id', String(item.id)))
            .send({
                displayName: `${P}-via-child-route`,
                menuItemId: seeded.singleItems[0].id,
                tablePosIndex: 99,
                parentTemplateId: seeded.templates[2].id,
            });
        expect(res.status).toBe(404);
        expect(
            await templateItemRepo.findOne({ where: { id: item.id } }),
        ).toEqual(expect.objectContaining({ displayName: item.displayName }));
    });

    it('template item reads reflect a parent write straight away (not cached)', async () => {
        const created = await postTemplate(`${P}-uncached-template`, [
            {
                displayName: `${P}-uncached-row`,
                menuItemId: seeded.singleItems[0].id,
                tablePosIndex: 1,
            },
        ]);
        const template = created.body as Template;
        const [item] = await itemsOf(template.id);
        const server = app.getHttpServer() as App;

        const before = await request(server).get(
            `/template-menu-items/${item.id}`,
        );
        expect((before.body as TemplateMenuItem).displayName).toBe(
            `${P}-uncached-row`,
        );

        const put = await request(server)
            .put(`/templates/${template.id}`)
            .send({
                businessId: template.businessId,
                version: template.version,
                name: template.name,
                templateMenuItems: [
                    { ...echo(item), displayName: `${P}-uncached-new` },
                ],
            });
        expect(put.status).toBe(200);

        const after = await request(server).get(
            `/template-menu-items/${item.id}`,
        );
        expect((after.body as TemplateMenuItem).displayName).toBe(
            `${P}-uncached-new`,
        );

        await request(server)
            .put(`/templates/${template.id}`)
            .send({
                businessId: template.businessId,
                name: template.name,
                templateMenuItems: [],
                version: (put.body as Template).version,
            });
        const gone = await request(server).get(
            `/template-menu-items/${item.id}`,
        );
        expect(gone.status).toBe(404);
    });
});
