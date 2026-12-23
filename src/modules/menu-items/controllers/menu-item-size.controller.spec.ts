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
import { MenuItemSizeDto } from '../dto/menu-item-size/menu-item-size.dto';
import { MenuItemSize } from '../entities/menu-item-size.entity';
import { getMenuItemTestingModule } from '../utils/menu-item-testing.module';
import { MenuItemTestingUtil } from '../utils/menu-item-testing.util';
import { MenuItemSizeController } from './menu-item-size.controller';

const P = `t${Date.now()}`;

describe('menu item size controller', () => {
    let testingUtil: MenuItemTestingUtil;
    let controller: MenuItemSizeController;
    let repo: Repository<MenuItemSize>;
    let sizes: MenuItemSize[];

    beforeAll(async () => {
        const module: TestingModule = await getMenuItemTestingModule();
        testingUtil = module.get<MenuItemTestingUtil>(MenuItemTestingUtil);
        controller = module.get<MenuItemSizeController>(MenuItemSizeController);
        repo = module.get(getRepositoryToken(MenuItemSize));
        ({ sizes } = await testingUtil.seedSizes(P));
    });

    afterAll(async () => {
        await repo.delete(sizes.map((row) => row.id));
    });

    it('create throws ValidationException when name already exists', async () => {
        const dto = plainToInstance(MenuItemSizeDto, {
            name: sizes[0].name,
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
            plainToInstance(MenuItemSizeDto, {
                name: `${P}-to-remove`,
            }),
        );
        await controller.remove(created.id);
        await expect(controller.findOne(created.id)).rejects.toThrow(
            NotFoundException,
        );
    });
});
