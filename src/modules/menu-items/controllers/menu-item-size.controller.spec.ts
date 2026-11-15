import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { CreateMenuItemSizeDto } from '../dto/menu-item-size/create-menu-item-size.dto';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MenuItemSizeController } from './menu-item-size.controller';

const P = `t${Date.now()}`;

describe('menu item size controller', () => {
    let testingUtil: MenuItemTestingUtil;
    let controller: MenuItemSizeController;
    let repo: Repository<MenuItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let otherBusiness: Business;
    let sizes: MenuItemSize[];

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        controller = module.get<MenuItemSizeController>(MenuItemSizeController);
        repo = module.get(getRepositoryToken(MenuItemSize));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        otherBusiness = await seedBusiness(businessRepo, P, 'other-business');
        ({ sizes } = await testingUtil.seedSizes(P, business.id));
    });

    afterAll(async () => {
        await repo.delete(sizes.map((row) => row.id));
        await businessRepo.delete([business.id, otherBusiness.id]);
    });

    it('create throws ValidationException when name already exists', async () => {
        const dto = plainToInstance(CreateMenuItemSizeDto, {
            name: sizes[0].name,
            businessId: business.id,
        });
        try {
            await controller.create(dto);
            throw new Error('expected ValidationException');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidationException);
            const err = e as ValidationException;
            expectValidationErrorPayload(
                err.errors,
                [],
                createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                    'name',
                ]),
            );
        }
    });

    it('remove deletes created size then findOne fails', async () => {
        const created = await controller.create(
            plainToInstance(CreateMenuItemSizeDto, {
                name: `${P}-to-remove`,
                businessId: business.id,
            }),
        );
        await controller.remove(created.id);
        await expect(controller.findOne(created.id)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('findAll business filter', () => {
        let otherBusinessRow: MenuItemSize;

        beforeAll(async () => {
            otherBusinessRow = await repo.save(
                repo.create({
                    name: `${P}-other-business-size`,
                    businessId: otherBusiness.id,
                }),
            );
        });

        afterAll(async () => {
            await repo.delete(otherBusinessRow.id);
        });

        const findAllFor = (businessId?: number) =>
            controller.findAll(
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                businessId,
            );

        it('cached results differ by business filter', async () => {
            const first = await findAllFor(business.id);
            const second = await findAllFor(otherBusiness.id);
            // Both calls again: now served from cache, still per business.
            const firstCached = await findAllFor(business.id);
            const secondCached = await findAllFor(otherBusiness.id);

            for (const result of [first, firstCached]) {
                const ids = result.items.map((row) => row.id);
                expect(ids).toEqual(
                    expect.arrayContaining(sizes.map((row) => row.id)),
                );
                expect(ids).not.toContain(otherBusinessRow.id);
            }
            for (const result of [second, secondCached]) {
                expect(result.items.map((row) => row.id)).toEqual([
                    otherBusinessRow.id,
                ]);
            }
        });
    });
});
