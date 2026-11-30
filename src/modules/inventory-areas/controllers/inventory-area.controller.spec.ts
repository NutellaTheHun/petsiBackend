import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../../../common/validation/validation-error';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryAreaDto } from '../dto/inventory-area/inventory-area.dto';
import { inventoryAreaToDto } from '../utils/entity-transformers/inventory-area.dto.transformer';
import { InventoryArea } from '../entities/inventory-area.entity';
import { InventoryAreaTestUtil } from '../utils/inventory-area-test.util';
import { getInventoryAreasTestingModule } from '../utils/inventory-areas-testing.module';
import { InventoryAreaService } from '../services/inventory-area.service';
import { InventoryAreaController } from './inventory-area.controller';

const P = `t${Date.now()}`;

describe('inventory area controller', () => {
    let testingUtil: InventoryAreaTestUtil;
    let locationTestUtil: LocationTestUtil;
    let testCtx: DatabaseTestContext;
    let controller: InventoryAreaController;
    let areaRepo: Repository<InventoryArea>;
    let areaService: InventoryAreaService;
    let requestContext: TestRequestContextService;
    let location: Location;
    let otherLocation: Location;
    let areas: InventoryArea[];
    let otherLocationAreas: InventoryArea[];

    const staffAtLocationContext = () => ({
        isOwner: false,
        locations: [{ locationId: location.id, roles: ['staff'] }],
    });

    beforeAll(async () => {
        const module: TestingModule = await getInventoryAreasTestingModule();
        testingUtil = module.get<InventoryAreaTestUtil>(InventoryAreaTestUtil);
        locationTestUtil = module.get<LocationTestUtil>(LocationTestUtil);
        controller = module.get<InventoryAreaController>(
            InventoryAreaController,
        );
        areaRepo = module.get(getRepositoryToken(InventoryArea));
        areaService = module.get(InventoryAreaService);
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        ({
            locations: [location, otherLocation],
        } = await locationTestUtil.seedLocations(P, 2));
        requestContext.setContext(staffAtLocationContext());

        ({ areas } = await testingUtil.seedAreas(P, location.id));
        ({ areas: otherLocationAreas } = await testingUtil.seedAreas(
            `${P}-other-loc`,
            otherLocation.id,
        ));
    });

    afterAll(async () => {
        await areaRepo.delete([
            ...areas.map((a) => a.id),
            ...otherLocationAreas.map((a) => a.id),
        ]);
        await locationTestUtil.deleteLocations(P, [location, otherLocation]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
        requestContext.setContext(staffAtLocationContext());
    });

    it('create throws ValidationException when name already exists', async () => {
        const dto = plainToInstance(InventoryAreaDto, {
            name: areas[0].name,
            locationId: location.id,
        });
        try {
            await controller.create(dto);
            throw new Error('expected ValidationException');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidationException);
            const err = e as ValidationException;
            expectValidationErrorSize(err.errors, 1);
            expectValidationErrorPayload(
                err.errors,
                [],
                createValidationErrorPayload('ALREADY_EXISTS', undefined, [
                    'name',
                ]),
            );
        }
    });

    it('remove deletes an area then findOne fails', async () => {
        const dto = plainToInstance(InventoryAreaDto, {
            name: `${P}-to-remove`,
            locationId: location.id,
        });
        const created = await controller.create(dto);
        await controller.remove(created.id);
        await expect(controller.findOne(created.id)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('location-scoped caching', () => {
        it('findOne cache does not leak across location contexts', async () => {
            requestContext.setContext(staffAtLocationContext());
            const cached = await controller.findOne(areas[0].id);
            expect(cached.id).toBe(areas[0].id);

            requestContext.setContext({
                isOwner: false,
                locations: [{ locationId: otherLocation.id, roles: ['staff'] }],
            });
            await expect(controller.findOne(areas[0].id)).rejects.toThrow(
                NotFoundException,
            );
        });

        it("a write from another caller's scope invalidates every location view of findOne", async () => {
            const area = await controller.create(
                plainToInstance(InventoryAreaDto, {
                    name: `${P}-scoped-findone`,
                    locationId: location.id,
                }),
            );
            testCtx.addCleanupFunction(async () => {
                await areaRepo.delete(area.id);
            });
            // cached under the staff caller's location scope
            await controller.findOne(area.id);

            // an owner-context writer (cache scope `|owner`) goes through
            // the service, not the controller
            requestContext.setContext({ isOwner: true, locations: [] });
            await areaService.update(
                area.id,
                inventoryAreaToDto(area, {
                    name: `${P}-scoped-findone-renamed`,
                }),
            );

            requestContext.setContext(staffAtLocationContext());
            expect((await controller.findOne(area.id)).name).toBe(
                `${P}-scoped-findone-renamed`,
            );
        });

        it('findAll cache does not leak across location contexts', async () => {
            requestContext.setContext(staffAtLocationContext());
            const ownResult = await controller.findAll(undefined, 100);
            expect(
                ownResult.items.find((a) => a.id === areas[0].id),
            ).toBeDefined();
            expect(
                ownResult.items.find((a) => a.id === otherLocationAreas[0].id),
            ).toBeUndefined();

            requestContext.setContext({
                isOwner: false,
                locations: [{ locationId: otherLocation.id, roles: ['staff'] }],
            });
            const otherResult = await controller.findAll(undefined, 100);
            expect(
                otherResult.items.find((a) => a.id === areas[0].id),
            ).toBeUndefined();
            expect(
                otherResult.items.find(
                    (a) => a.id === otherLocationAreas[0].id,
                ),
            ).toBeDefined();
        });

        it('create at one location invalidates the findAll cache for other location views', async () => {
            const adminContext = {
                isOwner: true,
                locations: [],
            };
            requestContext.setContext(adminContext);
            await controller.findAll(undefined, 100); // primes the owner's (all-locations) findAll cache

            requestContext.setContext(staffAtLocationContext());
            const created = await controller.create(
                plainToInstance(InventoryAreaDto, {
                    name: `${P}-invalidation-check`,
                    locationId: location.id,
                }),
            );

            requestContext.setContext(adminContext);
            const afterCreate = await controller.findAll(undefined, 100);
            expect(
                afterCreate.items.find((a) => a.id === created.id),
            ).toBeDefined();

            requestContext.setContext(staffAtLocationContext());
            await controller.remove(created.id);
        });
    });
});
