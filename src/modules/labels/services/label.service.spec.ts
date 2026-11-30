import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { MenuItemCategory } from '../../menu-items/entities/menu-item-category.entity';
import { MenuItemSize } from '../../menu-items/entities/menu-item-size.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { LabelDto } from '../dto/label/label.dto';
import { LabelType } from '../entities/label-type.entity';
import { Label } from '../entities/label.entity';
import { labelToDto } from '../utils/entity-transformers/label.dto.transformer';
import { getLabelsTestingModule } from '../utils/label-testing.module';
import { LabelTestingUtil } from '../utils/label-testing.util';
import { LabelService } from './label.service';

class TestableLabelService extends LabelService {
    async createEntityForTest(
        dto: LabelDto,
        manager: EntityManager,
    ): Promise<Label> {
        return this.createEntity(dto, manager);
    }
}

const P = `t${Date.now()}`;

describe('Label Service', () => {
    let labelService: TestableLabelService;
    let testingUtil: LabelTestingUtil;
    let testCtx: DatabaseTestContext;
    let dataSource: DataSource;

    let labelRepo: Repository<Label>;
    let labelTypeRepo: Repository<LabelType>;
    let itemRepo: Repository<MenuItem>;
    let categoryRepo: Repository<MenuItemCategory>;
    let sizeRepo: Repository<MenuItemSize>;
    let businessRepo: Repository<Business>;

    let business: Business;
    let labelTypes: LabelType[];
    let categories: MenuItemCategory[];
    let sizes: MenuItemSize[];
    let singleItems: MenuItem[];
    let fixedContainerItems: MenuItem[];
    let varContainerItems: MenuItem[];
    let labels: Label[];

    beforeAll(async () => {
        const module: TestingModule = await getLabelsTestingModule({
            labelServiceClass: TestableLabelService,
        });

        testingUtil = module.get<LabelTestingUtil>(LabelTestingUtil);
        labelService = module.get<TestableLabelService>(LabelService);
        dataSource = module.get(DataSource);
        labelRepo = module.get(getRepositoryToken(Label));
        labelTypeRepo = module.get(getRepositoryToken(LabelType));
        itemRepo = module.get(getRepositoryToken(MenuItem));
        categoryRepo = module.get(getRepositoryToken(MenuItemCategory));
        sizeRepo = module.get(getRepositoryToken(MenuItemSize));
        businessRepo = module.get(getRepositoryToken(Business));
        business = await seedBusiness(businessRepo, P);

        ({
            labelTypes,
            categories,
            sizes,
            singleItems,
            fixedContainerItems,
            varContainerItems,
            labels,
        } = await testingUtil.seedLabels(P, business.id));
    });

    afterAll(async () => {
        await labelRepo.delete(labels.map((l) => l.id));
        await labelTypeRepo.delete(labelTypes.map((t) => t.id));
        await itemRepo.delete([
            ...fixedContainerItems.map((i) => i.id),
            ...varContainerItems.map((i) => i.id),
            ...singleItems.map((i) => i.id),
        ]);
        await categoryRepo.delete(categories.map((c) => c.id));
        await sizeRepo.delete(sizes.map((s) => s.id));
        await businessRepo.delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    async function loadLabel(id: number): Promise<Label> {
        return labelRepo.findOneOrFail({
            where: { id },
            relations: ['menuItem', 'labelType'],
        });
    }

    describe('label lifecycle', () => {
        let label: Label;

        it('should create label', async () => {
            const dto = plainToInstance(LabelDto, {
                menuItemId: singleItems[0].id,
                // singleItems[0] is paired with labelTypes[0] by seedLabels
                labelTypeId: labelTypes[1].id,
                imageUrl: `${P}-lifecycle-label.png`,
            });

            await dataSource.transaction(async (manager) => {
                label = await labelService.createEntityForTest(dto, manager);
            });
            expect(label.id).toBeDefined();
            expect(label.imageUrl).toBe(dto.imageUrl);
            expect(label.menuItem.id).toBe(singleItems[0].id);
            expect(label.labelType.id).toBe(labelTypes[1].id);
        });

        it('starts at version 1, and an update returns the next version', async () => {
            const stored = await loadLabel(label.id);
            expect(stored.version).toBe(1);

            const updated = await labelService.update(
                label.id,
                labelToDto(stored, { imageUrl: `${P}-lifecycle-v2.png` }),
            );
            expect(updated.version).toBe(2);
        });

        it('a stale version is VERSION_CONFLICT and leaves the row untouched', async () => {
            const stored = await loadLabel(label.id);
            await expect(
                labelService.update(
                    label.id,
                    labelToDto(stored, {
                        imageUrl: `${P}-stale.png`,
                        version: 1,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await loadLabel(label.id);
            expect(after.imageUrl).toBe(`${P}-lifecycle-v2.png`);
            expect(after.version).toBe(2);
        });

        it('should remove label', async () => {
            await labelService.remove(label.id);
            await expect(labelService.findOne(label.id)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    it('should find seeded label in findAll search results by menuItem name', async () => {
        const result = await labelService.findAll({
            search: singleItems[0].name,
            limit: 100,
        });
        const found = result.items.find((l) => l.id === labels[0].id);
        expect(found).toBeDefined();
    });

    it('should find seeded labels filtered by labelType', async () => {
        const result = await labelService.findAll({
            filters: [`labelType=${labelTypes[0].id}`],
            limit: 100,
        });
        const found = result.items.find((l) => l.id === labels[0].id);
        expect(found).toBeDefined();
        expect(
            result.items.every(
                (l) => l.labelType?.id === labelTypes[0].id || !l.labelType,
            ),
        ).toBe(true);
    });

    it('should find one label with relations', async () => {
        const result = await labelService.findOne(labels[0].id, [
            'menuItem',
            'labelType',
        ]);
        expect(result.id).toBe(labels[0].id);
        expect(result.menuItem).toBeDefined();
        expect(result.labelType).toBeDefined();
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(labelService.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('update', () => {
        let spy: jest.SpyInstance;

        beforeEach(() => {
            spy = jest.spyOn(LabelService.prototype as any, 'updateEntity');
        });

        afterEach(() => {
            spy.mockRestore();
        });

        it('calls updateEntity when imageUrl changes', async () => {
            const label = await labelRepo.findOneOrFail({
                where: { id: labels[2].id },
                relations: ['menuItem', 'labelType'],
            });
            const dto = labelToDto(label, {
                imageUrl: `${P}-label-renamed.png`,
            });
            await labelService.update(label.id, dto);
            expect(spy).toHaveBeenCalled();
            const row = await labelRepo.findOneOrFail({
                where: { id: label.id },
            });
            expect(row.imageUrl).toBe(`${P}-label-renamed.png`);
        });
    });
});
