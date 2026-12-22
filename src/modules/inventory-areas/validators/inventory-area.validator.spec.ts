import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { InventoryAreaDto } from '../dto/inventory-area/inventory-area.dto';
import { InventoryArea } from '../entities/inventory-area.entity';
import { inventoryAreaToDto } from '../utils/entity-transformers/inventory-area.dto.transformer';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaValidator } from './inventory-area.validator';

const P = `t${Date.now()}`;

describe('inventory area validator', () => {
    let testingUtil: InventoryAreaTestUtil;
    let testCtx: DatabaseTestContext;

    let validator: InventoryAreaValidator;
    let areaRepo: Repository<InventoryArea>;
    let areas: InventoryArea[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);
        validator = module.get<InventoryAreaValidator>(InventoryAreaValidator);
        areaRepo = module.get(getRepositoryToken(InventoryArea));

        ({ areas } = await testingUtil.seedAreas(P));
    });

    afterAll(async () => {
        await areaRepo.delete(areas.map((a) => a.id));
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    it('successfully validate create: no validation errors', async () => {
        const dto: InventoryAreaDto = plainToInstance(InventoryAreaDto, {
            name: `${P}-new-area`,
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists (across all areas)', async () => {
        const dto: InventoryAreaDto = plainToInstance(InventoryAreaDto, {
            name: areas[0].name,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('successfully validate update: a renamed area', async () => {
        const errors = await validator.validateDto(
            inventoryAreaToDto(areas[0], { name: `${P}-updated-area` }),
            areas[0].id,
            areas[0],
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const errors = await validator.validateDto(
            inventoryAreaToDto(areas[0], { name: areas[1].name }),
            areas[0].id,
            areas[0],
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });
});
