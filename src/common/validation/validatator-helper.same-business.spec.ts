import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ObjectLiteral, Repository } from 'typeorm';
import { Business } from '../../modules/businesses/entities/business.entity';
import { seedBusiness } from '../../modules/businesses/utils/business-test.util';
import { InventoryItem } from '../../modules/inventory-items/entities/inventory-item.entity';
import { getInventoryItemTestingModule } from '../../modules/inventory-items/utils/inventory-item-testing-module';
import { SameBusinessReference, ValidatorHelper } from './validatator-helper';
import { ValidationErrorMap } from './validation-error';

/** The referencing entity's fields the helper reports errors on. */
type Referencing = ObjectLiteral & { first: unknown; second: unknown };

const P = `t${Date.now()}`;

describe('ValidatorHelper.enforceSameBusiness', () => {
    const helper = new ValidatorHelper<Referencing>();

    let businessRepo: Repository<Business>;
    let itemRepo: Repository<InventoryItem>;

    let business: Business;
    let otherBusiness: Business;
    // business-owned rows (inventory items carry a businessId)
    let item: InventoryItem;
    let otherItem: InventoryItem;
    let item2: InventoryItem;

    const ref = (
        field: 'first' | 'second',
        repo: SameBusinessReference<Referencing>['repo'],
        id: number | null | undefined,
    ): SameBusinessReference<Referencing> => ({ field, repo, id });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        businessRepo = module.get(getRepositoryToken(Business));
        itemRepo = module.get(getRepositoryToken(InventoryItem));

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
