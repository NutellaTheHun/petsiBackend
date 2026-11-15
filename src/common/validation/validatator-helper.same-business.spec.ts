import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ObjectLiteral, Repository } from 'typeorm';
import { Business } from '../../modules/businesses/entities/business.entity';
import { seedBusiness } from '../../modules/businesses/utils/business-test.util';
import { InventoryItemCategory } from '../../modules/inventory-items/entities/inventory-item-category.entity';
import { InventoryItemPackage } from '../../modules/inventory-items/entities/inventory-item-package.entity';
import { getInventoryItemTestingModule } from '../../modules/inventory-items/utils/inventory-item-testing-module';
import { ValidatorIdentityBaseInterface } from '../base/validator-identity.base.interface';
import { SameBusinessReference, ValidatorHelper } from './validatator-helper';
import { ValidationErrorMap } from './validation-error';

/** The referencing entity's fields the helper reports errors on. */
type Referencing = ObjectLiteral & { package: unknown; category: unknown };

const P = `t${Date.now()}`;

describe('ValidatorHelper.enforceSameBusiness', () => {
    const helper = new ValidatorHelper<
        Referencing,
        ValidatorIdentityBaseInterface
    >();

    let businessRepo: Repository<Business>;
    let packageRepo: Repository<InventoryItemPackage>;
    let categoryRepo: Repository<InventoryItemCategory>;

    let business: Business;
    let otherBusiness: Business;
    let pkg: InventoryItemPackage;
    let otherPkg: InventoryItemPackage;
    let category: InventoryItemCategory;

    const ref = (
        field: 'package' | 'category',
        repo: SameBusinessReference<Referencing>['repo'],
        id: number | null | undefined,
    ): SameBusinessReference<Referencing> => ({ field, repo, id });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryItemTestingModule();
        businessRepo = module.get(getRepositoryToken(Business));
        packageRepo = module.get(getRepositoryToken(InventoryItemPackage));
        categoryRepo = module.get(getRepositoryToken(InventoryItemCategory));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        pkg = await packageRepo.save({
            name: `${P}-pkg`,
            businessId: business.id,
        });
        otherPkg = await packageRepo.save({
            name: `${P}-other-pkg`,
            businessId: otherBusiness.id,
        });
        category = await categoryRepo.save({
            name: `${P}-cat`,
            businessId: business.id,
        });
    });

    afterAll(async () => {
        await packageRepo.delete([pkg.id, otherPkg.id]);
        await categoryRepo.delete(category.id);
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    it('accepts references in the same business', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [
                ref('package', packageRepo, pkg.id),
                ref('category', categoryRepo, category.id),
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
                ref('package', packageRepo, otherPkg.id),
                ref('category', categoryRepo, category.id),
            ],
            errMap,
        );
        expect(errMap.collectLoggedErrors()).toEqual([
            expect.objectContaining({
                code: 'REFERENCE_NOT_FOUND',
                fields: ['package'],
                value: otherPkg.id,
            }),
        ]);
    });

    it('rejects a missing row as REFERENCE_NOT_FOUND', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [ref('package', packageRepo, 9_999_999)],
            errMap,
        );
        expect(errMap.collectLoggedErrors()).toEqual([
            expect.objectContaining({
                code: 'REFERENCE_NOT_FOUND',
                fields: ['package'],
                value: 9_999_999,
            }),
        ]);
    });

    it('reports each bad reference when several share a repository', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [
                ref('package', packageRepo, otherPkg.id),
                ref('category', packageRepo, 9_999_999),
                ref('package', packageRepo, pkg.id),
            ],
            errMap,
        );
        expect(errMap.collectLoggedErrors().map((e) => e.value)).toEqual([
            otherPkg.id,
            9_999_999,
        ]);
    });

    it('skips null ids, and skips everything when the business is unknown', async () => {
        const errMap = new ValidationErrorMap('root');
        await helper.enforceSameBusiness(
            business.id,
            [ref('package', packageRepo, null)],
            errMap,
        );
        await helper.enforceSameBusiness(
            undefined,
            [ref('package', packageRepo, otherPkg.id)],
            errMap,
        );
        expect(errMap.isEmpty()).toBe(true);
    });
});
