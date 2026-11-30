import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { QueryFailedError, Repository } from 'typeorm';
import { VersionConflictException } from '../../../common/exceptions/version-conflict.exception';
import { ValidationException } from '../../../common/validation/validation-exception';
import { DatabaseTestContext } from '../../../test/DatabaseTestContext';
import { MenuItemDynamicPropertyValue } from '../../menu-items/entities/menu-item-dynamic-property-value.entity';
import { MenuItem } from '../../menu-items/entities/menu-item.entity';
import { Business } from '../../businesses/entities/business.entity';
import { seedBusiness } from '../../businesses/utils/business-test.util';
import { DynamicPropertyConfigDto } from '../dto/dynamic-property-config/dynamic-property-config.dto';
import {
    DynamicPropertyConfig,
    HolderEntityType,
    ValueType,
} from '../entities/dynamic-property-config.entity';
import { getDynamicPropertiesTestingModule } from '../utils/dynamic-properties-testing.module';
import { dynamicPropertyConfigToDto } from '../utils/entity-transformers/dynamic-property-config.dto.transformer';
import { DynamicPropertyConfigService } from './dynamic-property-config.service';

const P = `t${Date.now()}`;

/** A full create DTO for a filepath config; `merge` replaces fields. */
function configDto(
    propertyName: string,
    merge: Partial<DynamicPropertyConfigDto> = {},
): DynamicPropertyConfigDto {
    return plainToInstance(DynamicPropertyConfigDto, {
        holderEntityType: HolderEntityType.MenuItem,
        holderCategoryId: null,
        propertyName,
        valueType: ValueType.Filepath,
        valueEntityType: null,
        valueEntityCategoryId: null,
        ...merge,
    });
}

describe('DynamicPropertyConfigService', () => {
    let service: DynamicPropertyConfigService;
    let configRepo: Repository<DynamicPropertyConfig>;
    let menuItemRepo: Repository<MenuItem>;
    let dynPropValueRepo: Repository<MenuItemDynamicPropertyValue>;
    let testCtx: DatabaseTestContext;

    let business: Business;
    let lockTestMenuItem: MenuItem;

    const createConfig = async (dto: DynamicPropertyConfigDto) => {
        const created = await service.create(dto);
        testCtx.addCleanupFunction(async () => {
            await configRepo.delete(created.id);
        });
        return created;
    };

    const addValue = async (config: DynamicPropertyConfig, text: string) => {
        const value = await dynPropValueRepo.save({
            menuItem: { id: lockTestMenuItem.id },
            config: { id: config.id },
            valueText: text,
        });
        testCtx.addCleanupFunction(async () => {
            await dynPropValueRepo.delete(value.id);
        });
    };

    beforeAll(async () => {
        const module: TestingModule = await getDynamicPropertiesTestingModule();

        service = module.get(DynamicPropertyConfigService);
        configRepo = module.get(getRepositoryToken(DynamicPropertyConfig));
        menuItemRepo = module.get(getRepositoryToken(MenuItem));
        dynPropValueRepo = module.get(
            getRepositoryToken(MenuItemDynamicPropertyValue),
        );

        business = await seedBusiness(
            menuItemRepo.manager.getRepository(Business),
            P,
        );
        lockTestMenuItem = await menuItemRepo.save({
            name: `${P}-lock-test-item`,
            businessId: business.id,
        } as MenuItem);
    });

    afterAll(async () => {
        await menuItemRepo.delete(lockTestMenuItem.id);
        await menuItemRepo.manager.getRepository(Business).delete(business.id);
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    describe('config lifecycle (versioned full PUT)', () => {
        let config: DynamicPropertyConfig;

        afterAll(async () => {
            if (config) {
                await configRepo.delete(config.id);
            }
        });

        it('creates at version 1 with fieldRenderType', async () => {
            config = await service.create(
                configDto(`${P}-vegan-counterpart`, {
                    valueType: ValueType.EntityReference,
                    valueEntityType: 'menuItem',
                }),
            );
            expect(config.id).toBeDefined();
            expect(config.holderEntityType).toEqual(HolderEntityType.MenuItem);
            expect(config.propertyName).toEqual(`${P}-vegan-counterpart`);
            expect(config.valueType).toEqual(ValueType.EntityReference);
            expect(config.valueEntityType).toEqual('menuItem');
            expect(config.fieldRenderType).toEqual('entity-select');
            expect(config.version).toBe(1);
        });

        it('updates with the current version and returns the next one', async () => {
            const updated = await service.update(
                config.id,
                dynamicPropertyConfigToDto(config, {
                    propertyName: `${P}-after-update`,
                    valueType: ValueType.Filepath,
                    valueEntityType: null,
                }),
            );
            expect(updated.version).toBe(2);
            expect(updated.fieldRenderType).toEqual('file-upload');
            const reloaded = await configRepo.findOneOrFail({
                where: { id: config.id },
            });
            expect(reloaded.propertyName).toEqual(`${P}-after-update`);
            expect(reloaded.valueType).toEqual(ValueType.Filepath);
            expect(reloaded.valueEntityType).toBeNull();
            expect(reloaded.version).toBe(2);
            config = reloaded;
        });

        it('a stale version is VERSION_CONFLICT and leaves the config untouched', async () => {
            await expect(
                service.update(
                    config.id,
                    dynamicPropertyConfigToDto(config, {
                        propertyName: `${P}-stale`,
                        version: 1,
                    }),
                ),
            ).rejects.toThrow(VersionConflictException);
            const after = await configRepo.findOneOrFail({
                where: { id: config.id },
            });
            expect(after.propertyName).toEqual(`${P}-after-update`);
            expect(after.version).toBe(2);
        });

        it('findOne returns fieldRenderType', async () => {
            const found = await service.findOne(config.id);
            expect(found.fieldRenderType).toEqual('file-upload');
        });
    });

    it('creates a filepath config and derives fieldRenderType as file-upload', async () => {
        const result = await createConfig(configDto(`${P}-spec-sheet`));
        expect(result.fieldRenderType).toEqual('file-upload');
    });

    it('enforces propertyName uniqueness per holderEntityType', async () => {
        const propertyName = `${P}-unique-name-test`;
        await createConfig(configDto(propertyName));

        await expect(service.create(configDto(propertyName))).rejects.toThrow(
            ValidationException,
        );
    });

    it('rejects a reference config without valueEntityType as MISSING_PROPERTY', async () => {
        let caught: ValidationException | undefined;
        try {
            await service.create(
                configDto(`${P}-missing-entity-type`, {
                    valueType: ValueType.EntityReference,
                }),
            );
        } catch (e) {
            caught = e as ValidationException;
        }
        expect(caught).toBeInstanceOf(ValidationException);
        expect(caught!.errors.errorPayload).toEqual([
            expect.objectContaining({
                errorCode: 'MISSING_PROPERTY',
                fields: ['valueEntityType'],
            }),
        ]);
    });

    it('deletes a config and removes it from the database', async () => {
        const created = await service.create(configDto(`${P}-to-be-deleted`));

        expect(await service.remove(created.id)).toBe(true);
        await expect(service.findOne(created.id)).rejects.toThrow(
            NotFoundException,
        );
    });

    it('allows renaming propertyName when value rows exist', async () => {
        const config = await createConfig(
            configDto(`${P}-lock-test-rename-prop`),
        );
        await addValue(config, '/file');

        const updated = await service.update(
            config.id,
            dynamicPropertyConfigToDto(config, {
                propertyName: `${P}-lock-test-rename-prop-updated`,
            }),
        );
        expect(updated.propertyName).toEqual(
            `${P}-lock-test-rename-prop-updated`,
        );
    });

    it('returns IMMUTABLE_FIELD for each changed structural field when value rows exist', async () => {
        const config = await createConfig(
            configDto(`${P}-lock-test-locked-field-prop`),
        );
        await addValue(config, '/file2');

        let caught: ValidationException | undefined;
        try {
            await service.update(
                config.id,
                dynamicPropertyConfigToDto(config, {
                    valueType: ValueType.EntityReference,
                    valueEntityType: 'menuItem',
                }),
            );
        } catch (e) {
            caught = e as ValidationException;
        }

        expect(caught).toBeInstanceOf(ValidationException);
        expect(caught!.errors.errorPayload).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    errorCode: 'IMMUTABLE_FIELD',
                    fields: ['valueType'],
                }),
                expect.objectContaining({
                    errorCode: 'IMMUTABLE_FIELD',
                    fields: ['valueEntityType'],
                }),
            ]),
        );
        expect(caught!.errors.errorPayload).toHaveLength(2);
    });

    it('an echo update passes when value rows exist', async () => {
        const config = await createConfig(configDto(`${P}-lock-test-echo`));
        await addValue(config, '/file3');

        const updated = await service.update(
            config.id,
            dynamicPropertyConfigToDto(config),
        );
        expect(updated.version).toBe(2);
    });

    it('allows changing a structural field when no value rows exist', async () => {
        const config = await createConfig(
            configDto(`${P}-lock-test-no-values-prop`),
        );

        const updated = await service.update(
            config.id,
            dynamicPropertyConfigToDto(config, {
                valueType: ValueType.EntityReference,
                valueEntityType: 'menuItem',
            }),
        );
        expect(updated.valueType).toEqual(ValueType.EntityReference);
    });

    it('findOne throws NotFoundException for nonexistent id', async () => {
        await expect(service.findOne(9_999_999)).rejects.toThrow(
            NotFoundException,
        );
    });

    describe('global configs', () => {
        it('the database enforces one config per (holder type, property name)', async () => {
            const row = {
                holderEntityType: HolderEntityType.MenuItem,
                propertyName: `${P}-db-unique-prop`,
                valueType: ValueType.Filepath,
                valueEntityType: null,
            } as DynamicPropertyConfig;
            const first = await configRepo.save(configRepo.create(row));
            testCtx.addCleanupFunction(async () => {
                await configRepo.delete(first.id);
            });

            await expect(
                configRepo.insert(configRepo.create(row)),
            ).rejects.toThrow(QueryFailedError);
        });
    });
});
