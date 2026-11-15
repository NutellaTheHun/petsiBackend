import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { CreateBusinessDto } from '../dto/create-business.dto';
import { UpdateBusinessDto } from '../dto/update-business.dto';
import { Business } from '../entities/business.entity';
import { seedBusiness } from '../utils/business-test.util';
import { getBusinessesTestingModule } from '../utils/businesses-testing.module';
import { businessToUpdateDto } from '../utils/entity-transformers/business.dto.transformer';
import { BusinessService } from './business.service';

const P = `t${Date.now()}`;

describe('Business Service', () => {
    let service: BusinessService;
    let repo: Repository<Business>;
    let testCtx: DatabaseTestContext;

    let business: Business;
    let otherBusiness: Business;

    beforeAll(async () => {
        const module: TestingModule = await getBusinessesTestingModule();
        service = module.get(BusinessService);
        repo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(repo, P);
        otherBusiness = await seedBusiness(repo, P, 'other-business');
    });

    afterAll(async () => {
        await repo.delete([business.id, otherBusiness.id]);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('business lifecycle', () => {
        let created: Business;

        afterAll(async () => {
            if (created) {
                await repo.delete(created.id);
            }
        });

        it('should create', async () => {
            created = await service.create(
                plainToInstance(CreateBusinessDto, {
                    name: `${P}-created`,
                }),
            );
            expect(created.id).toBeDefined();
            expect(created.name).toBe(`${P}-created`);
            expect(created.createdAt).toBeInstanceOf(Date);
        });

        it('should rename', async () => {
            await service.update(
                created.id,
                plainToInstance(UpdateBusinessDto, {
                    name: `${P}-renamed`,
                }),
            );
            const reloaded = await repo.findOneOrFail({
                where: { id: created.id },
            });
            expect(reloaded.name).toBe(`${P}-renamed`);
        });

        it('should get by id', async () => {
            const found = await service.findOne(created.id);
            expect(found.name).toBe(`${P}-renamed`);
        });
    });

    it('rejects creating a business with a duplicate name', async () => {
        await expect(
            service.create(
                plainToInstance(CreateBusinessDto, { name: business.name }),
            ),
        ).rejects.toThrow(ValidationException);
    });

    it('rejects renaming a business to another business name', async () => {
        await expect(
            service.update(
                otherBusiness.id,
                businessToUpdateDto(otherBusiness, { name: business.name }),
            ),
        ).rejects.toThrow(ValidationException);
    });

    it('lists the seeded business', async () => {
        // A large limit: businesses from every spec share the table.
        const result = await service.findAll({ limit: 1000 });
        expect(result.items.map((b) => b.id)).toEqual(
            expect.arrayContaining([business.id, otherBusiness.id]),
        );
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('change detector on update', () => {
        let spy: jest.SpyInstance;

        beforeEach(() => {
            spy = jest.spyOn(BusinessService.prototype as any, 'updateEntity');
        });

        afterEach(() => {
            spy.mockRestore();
        });

        it('skips updateEntity when nothing changed', async () => {
            await service.update(business.id, businessToUpdateDto(business));
            expect(spy).not.toHaveBeenCalled();
        });
    });
});
