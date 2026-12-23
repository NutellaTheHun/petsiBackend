import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ObjectLiteral, Repository } from 'typeorm';
import { Business } from '../../modules/businesses/entities/business.entity';
import { seedBusiness } from '../../modules/businesses/utils/business-test.util';
import { MenuItem } from '../../modules/menu-items/entities/menu-item.entity';
import { getMenuItemTestingModule } from '../../modules/menu-items/utils/menu-item-testing.module';
import { SameBusinessReference, ValidatorHelper } from './validatator-helper';
import { ValidationErrorMap } from './validation-error';

/** The referencing entity's fields the helper reports errors on. */
type Referencing = ObjectLiteral & { first: unknown; second: unknown };

const P = `t${Date.now()}`;

describe('ValidatorHelper.enforceSameBusiness', () => {
    const helper = new ValidatorHelper<Referencing>();

    let businessRepo: Repository<Business>;
    let itemRepo: Repository<MenuItem>;

    let business: Business;
    let otherBusiness: Business;
    // business-owned rows (menu items carry a businessId)
    let item: MenuItem;
    let otherItem: MenuItem;
    let item2: MenuItem;

    const ref = (
        field: 'first' | 'second',
        repo: SameBusinessReference<Referencing>['repo'],
        id: number | null | undefined,
    ): SameBusinessReference<Referencing> => ({ field, repo, id });

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        businessRepo = module.get(getRepositoryToken(Business));
        itemRepo = module.get(getRepositoryToken(MenuItem));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        item = await itemRepo.save({
            name: `${P}-item`,
            businessId: business.id,
        });
        otherItem = await itemRepo.save({
            name: `${P}-other-item`,
            businessId: otherBusiness.id,
        });
        item2 = await itemRepo.save({
            name: `${P}-item-2`,
            businessId: business.id,
        });
    });

    afterAll(async () => {
        await itemRepo.delete([item.id, otherItem.id, item2.id]);
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    it('accepts references in the same business', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [
                ref('first', itemRepo, item.id),
                ref('second', itemRepo, item2.id),
            ],
            errMap,
        );
        expect(errMap.isEmpty()).toBe(true);
    });

    it('rejects a reference to another business as REFERENCE_NOT_FOUND on its field', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [
                ref('first', itemRepo, otherItem.id),
                ref('second', itemRepo, item2.id),
            ],
            errMap,
        );
        expect(errMap.collectLoggedErrors()).toEqual([
            expect.objectContaining({
                code: 'REFERENCE_NOT_FOUND',
                fields: ['first'],
                value: otherItem.id,
            }),
        ]);
    });

    it('rejects a missing row as REFERENCE_NOT_FOUND', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [ref('first', itemRepo, 9_999_999)],
            errMap,
        );
        expect(errMap.collectLoggedErrors()).toEqual([
            expect.objectContaining({
                code: 'REFERENCE_NOT_FOUND',
                fields: ['first'],
                value: 9_999_999,
            }),
        ]);
    });

    it('reports each bad reference when several share a repository', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [
                ref('first', itemRepo, otherItem.id),
                ref('second', itemRepo, 9_999_999),
                ref('first', itemRepo, item.id),
            ],
            errMap,
        );
        expect(errMap.collectLoggedErrors().map((e) => e.value)).toEqual([
            otherItem.id,
            9_999_999,
        ]);
    });

    it('skips null ids, and skips everything when the business is unknown', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [ref('first', itemRepo, null)],
            errMap,
        );
        await helper.enforceSameBusiness(
            undefined,
            [ref('first', itemRepo, otherItem.id)],
            errMap,
        );
        expect(errMap.isEmpty()).toBe(true);
    });
});
