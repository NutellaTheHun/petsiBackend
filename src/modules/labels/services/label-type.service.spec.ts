import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { LabelTypeDto } from '../dto/label-type/label-type.dto';
import { LabelType } from '../entities/label-type.entity';
import { labelTypeToDto } from '../utils/entity-transformers/label-type.dto.transformer';
import { getLabelsTestingModule } from '../utils/label-testing.module';
import { LabelTestingUtil } from '../utils/label-testing.util';
import { LabelTypeService } from './label-type.service';

class TestableLabelTypeService extends LabelTypeService {
    async createEntityForTest(
        dto: LabelTypeDto,
        manager: EntityManager,
    ): Promise<LabelType> {
        return this.createEntity(dto, manager);
    }
}

const P = `t${Date.now()}`;

describe('Label type Service', () => {
    let typeService: TestableLabelTypeService;
    let testingUtil: LabelTestingUtil;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;
    let typeRepo: Repository<LabelType>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let labelTypes: LabelType[];

    beforeAll(async () => {
        const module: TestingModule = await getLabelsTestingModule({
            labelTypeServiceClass: TestableLabelTypeService,
        });

        testingUtil = module.get<LabelTestingUtil>(LabelTestingUtil);
        typeService = module.get<TestableLabelTypeService>(LabelTypeService);
        dataSource = module.get(DataSource);
        typeRepo = module.get(getRepositoryToken(LabelType));
        businessRepo = module.get(getRepositoryToken(Business));

        business = await seedBusiness(businessRepo, P);
        ({ labelTypes } = await testingUtil.seedLabelTypes(P, business.id));
    });

    afterAll(async () => {
        await typeRepo.delete(labelTypes.map((t) => t.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('label type lifecycle', () => {
        let type: LabelType;

        it('should create type', async () => {
            const dto = plainToInstance(LabelTypeDto, {
                businessId: business.id,
                name: `${P}-lifecycle-type`,
                length: 500,
                width: 300,
            });

            await dataSource.transaction(async (manager) => {
                type = await typeService.createEntityForTest(dto, manager);
            });
            expect(type.id).toBeDefined();
            expect(type.name).toBe(dto.name);
            expect(type.length).toBe(dto.length);
            expect(type.width).toBe(dto.width);
        });

        it('starts at version 1, and an update returns the next version', async () => {
            const stored = await typeRepo.findOneOrFail({
                where: { id: type.id },
            });
            expect(stored.version).toBe(1);

            const updated = await typeService.update(
                type.id,
                labelTypeToDto(stored, { width: 260 }),
            );
            expect(updated.version).toBe(2);
            expect(updated.width).toBe(260);
        });

        it('a stale version is VERSION_CONFLICT and leaves the row untouched', async () => {
            const stored = await typeRepo.findOneOrFail({
                where: { id: type.id },
            });
            await expect(
                typeService.update(
                    type.id,
                    labelTypeToDto(stored, { width: 999, version: 1 }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await typeRepo.findOneOrFail({
                where: { id: type.id },
            });
            expect(after.width).toBe(260);
            expect(after.version).toBe(2);
        });

        it('should remove type', async () => {
            await typeService.remove(type.id);
            await expect(typeService.findOne(type.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded type in findAll results', async () => {
        const result = await typeService.findAll({
            limit: 100,
            businessId: business.id,
        });
        const found = result.items.find((t) => t.id === labelTypes[0].id);
        expect(found).toBeDefined();
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(typeService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('update', () => {
        let spy: jest.SpyInstance;

        beforeEach(() => {
            spy = jest.spyOn(LabelTypeService.prototype as any, 'updateEntity');
        });

        afterEach(() => {
            spy.mockRestore();
        });

        it('calls updateEntity when name changes', async () => {
            const type = await typeRepo.findOneOrFail({
                where: { id: labelTypes[2].id },
            });
            const dto = labelTypeToDto(type, { name: `${P}-type-renamed` });
            await typeService.update(type.id, dto);
            expect(spy).toHaveBeenCalled();
            const row = await typeRepo.findOneOrFail({
                where: { id: type.id },
            });
            expect(row.name).toBe(`${P}-type-renamed`);
        });
    });

    it('create through the service stores the business from the DTO', async () => {
        const created = await typeService.create(
            plainToInstance(LabelTypeDto, {
                businessId: business.id,
                name: `${P}-type-via-service`,
                length: 100,
                width: 100,
            }),
        );
        testCtx.addCleanupFunction(async () => {
            await typeRepo.delete(created.id);
        });
        expect(created.businessId).toBe(business.id);
    });
});
