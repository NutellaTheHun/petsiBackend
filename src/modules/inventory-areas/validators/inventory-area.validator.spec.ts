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
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryAreaDto } from '../dto/inventory-area/inventory-area.dto';
import { InventoryArea } from '../entities/inventory-area.entity';
import { inventoryAreaToDto } from '../utils/entity-transformers/inventory-area.dto.transformer';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaValidator } from './inventory-area.validator';

const P = `t${Date.now()}`;

describe('inventory area validator', () => {
    let testingUtil: InventoryAreaTestUtil;
    let locationTestUtil: LocationTestUtil;
    let testCtx: DatabaseTestContext;
    let requestContext: TestRequestContextService;

    let validator: InventoryAreaValidator;
    let areaRepo: Repository<InventoryArea>;
    let locationA: Location;
    let locationB: Location;
    let areas: InventoryArea[];

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);
        locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);
        validator = module.get<InventoryAreaValidator>(InventoryAreaValidator);
        areaRepo = module.get(getRepositoryToken(InventoryArea));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        ({
            locations: [locationA, locationB],
        } = await locationTestUtil.seedLocations(P, 2));
        requestContext.setContext({ isOwner: true, locations: [] });

        ({ areas } = await testingUtil.seedAreas(P, locationA.id));
    });

    afterAll(async () => {
        await areaRepo.delete(areas.map((a) => a.id));
        await locationTestUtil.deleteLocations(P, [locationA, locationB]);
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
            locationId: locationA.id,
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: InventoryAreaDto = plainToInstance(InventoryAreaDto, {
            name: areas[0].name,
            locationId: locationA.id,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('allows the same name at a different location', async () => {
        const dto: InventoryAreaDto = plainToInstance(InventoryAreaDto, {
            name: areas[0].name,
            locationId: locationB.id,
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('successfully validate update: an echoed locationId passes', async () => {
        const errors = await validator.validateDto(
            inventoryAreaToDto(areas[0], { name: `${P}-updated-area` }),
            areas[0].id,
            areas[0],
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: a changed locationId is IMMUTABLE_FIELD', async () => {
        const errors = await validator.validateDto(
            inventoryAreaToDto(areas[0], { locationId: locationB.id }),
            areas[0].id,
            areas[0],
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                'locationId',
            ]),
        );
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
