import { ForbiddenException } from '@nestjs/common';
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
import { TestRequestContextService } from '../../../test/mocks/test-request-context.service';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { Location } from '../../locations/entities/location.entity';
import { LocationTestUtil } from '../../locations/utils/location-test.util';
import { RequestContextService } from '../../request-context/RequestContextService';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { CreateSettingDto } from '../dto/create-setting.dto';
import { getSettingsTestingModule } from '../utils/settings-testing.module';
import { SettingsController } from './settings.controller';

const P = `t${Date.now()}`;

describe('settings controller', () => {
    let controller: SettingsController;
    let tenantRepo: Repository<Tenant>;
    let businessRepo: Repository<Business>;
    let requestContext: TestRequestContextService;

    let tenant: Tenant;
    let business: Business;
    let locationA: Location;
    let locationB: Location;

    beforeAll(async () => {
        const module: TestingModule = await getSettingsTestingModule();
        controller = module.get<SettingsController>(SettingsController);
        tenantRepo = module.get(getRepositoryToken(Tenant));
        businessRepo = module.get(getRepositoryToken(Business));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        business = await seedBusiness(businessRepo, P);
        ({
            tenant,
            locations: [locationA, locationB],
        } = await module
            .get(LocationTestUtil)
            .seedLocations(P, undefined, 2, business));
    });

    afterAll(async () => {
        await tenantRepo.delete(tenant.id);
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        requestContext.setContext({
            isOwner: false,
            locations: [{ locationId: locationA.id, roles: ['manager'] }],
        });
    });

    it('create throws ValidationException when the setting key is unregistered', async () => {
        const dto = plainToInstance(CreateSettingDto, {
            businessId: business.id,
            name: `${P}-bogus-key`,
            value: 'x',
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
                createValidationErrorPayload('INCONSISTENT_STATE', undefined, [
                    'name',
                ]),
            );
        }
    });

    it('the effective read throws ForbiddenException for a location the caller is not assigned to', async () => {
        await expect(controller.getEffective(locationB.id)).rejects.toThrow(
            ForbiddenException,
        );
    });
});
