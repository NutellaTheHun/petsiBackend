import { NotFoundException } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { Repository } from 'typeorm';
import { NamedLookupService } from '../common/base/named-lookup.service';
import {
    NamedLookupEntityBase,
    NamedLookupFields,
    NamedLookupRow,
} from '../common/base/named-lookup.validator';
import { DtoValidationException } from '../common/exceptions/dto-validation-exception';
import { VersionConflictException } from '../common/exceptions/version-conflict.exception';
import { ValidationErrorCode } from '../common/validation/validation-error-codes';
import {
    createValidationErrorPayload,
    expectValidationErrorPayload,
    expectValidationErrorSize,
} from '../common/validation/validation-error';
import { ValidationException } from '../common/validation/validation-exception';

export interface NamedLookupSuiteConfig<E extends NamedLookupRow> {
    /** Prefix for the rows this suite creates (the spec file's `P`). */
    P: string;
    getModule: () => Promise<TestingModule>;
    /** The entity's service class (its DI token). */
    service: abstract new (
        ...args: never[]
    ) => NamedLookupService<NamedLookupEntityBase>;
    entity: new () => E;
    dto: new () => NamedLookupFields;
    /** The entity's entity-to-DTO function. */
    toDto(entity: E, merge?: Partial<NamedLookupFields>): NamedLookupFields;
}

/**
 * The shared contract of a named lookup table, through its service's public
 * `create`/`update`/`remove`: the name is unique across the whole table
 * (`ALREADY_EXISTS`), there is no business, and optimistic versioning. Call it inside the entity's service spec.
 */
export function describeNamedLookupContract<E extends NamedLookupRow>(
    config: NamedLookupSuiteConfig<E>,
): void {
    const { P } = config;

    describe('named lookup contract', () => {
        let service: NamedLookupService<NamedLookupEntityBase>;
        let repo: Repository<E>;
        let taken: E;

        const dto = (fields: Partial<NamedLookupFields>) =>
            plainToInstance(config.dto, fields);

        async function expectValidationError(
            promise: Promise<unknown>,
            code: ValidationErrorCode,
            field: string,
        ): Promise<void> {
            const err: unknown = await promise.then(
                () => undefined,
                (e: unknown) => e,
            );
            expect(err).toBeInstanceOf(ValidationException);
            const { errors } = err as ValidationException;
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload(code, undefined, [field]),
            );
        }

        beforeAll(async () => {
            const module = await config.getModule();
            service = module.get(config.service);
            repo = module.get(getRepositoryToken(config.entity));
            taken = await repo.save(repo.create({ name: `${P}-taken` } as E));
        });

        afterAll(async () => {
            await repo.delete(taken.id);
        });

        describe('lifecycle', () => {
            let created: E;

            it('creates at version 1 with no business, ignoring a sent version', async () => {
                created = (await service.create(
                    dto({
                        name: `${P}-lookup`,
                        version: 7,
                    }),
                )) as E;
                expect(created.id).toBeDefined();
                expect(created.name).toBe(`${P}-lookup`);
                expect(created).not.toHaveProperty('businessId');
                expect(created.version).toBe(1);
            });

            it('renames with the current version, bumping the version', async () => {
                const updated = await service.update(
                    created.id,
                    config.toDto(created, { name: `${P}-lookup-renamed` }),
                );
                expect(updated.version).toBe(2);
                const reloaded = await repo.findOneByOrFail({
                    id: created.id,
                } as never);
                expect(reloaded.name).toBe(`${P}-lookup-renamed`);
                expect(reloaded.version).toBe(2);
                created = reloaded;
            });

            it('a stale version is VERSION_CONFLICT and leaves the row untouched', async () => {
                await expect(
                    service.update(
                        created.id,
                        config.toDto(created, {
                            name: `${P}-lookup-stale`,
                            version: created.version - 1,
                        }),
                    ),
                ).rejects.toThrow(VersionConflictException);
                const reloaded = await repo.findOneByOrFail({
                    id: created.id,
                } as never);
                expect(reloaded.name).toBe(created.name);
                expect(reloaded.version).toBe(created.version);
            });

            it('a missing version is a DTO-layer INVALID_REQUEST', async () => {
                await expect(
                    service.update(
                        created.id,
                        config.toDto(created, { version: undefined }),
                    ),
                ).rejects.toThrow(DtoValidationException);
            });

            it('renaming to a taken name is ALREADY_EXISTS', async () => {
                await expectValidationError(
                    service.update(
                        created.id,
                        config.toDto(created, { name: taken.name }),
                    ),
                    'ALREADY_EXISTS',
                    'name',
                );
            });

            it('removes', async () => {
                await service.remove(created.id);
                await expect(service.findOne(created.id)).rejects.toThrow(
                    NotFoundException,
                );
            });
        });

        it('create with a taken name is ALREADY_EXISTS', async () => {
            await expectValidationError(
                service.create(dto({ name: taken.name })),
                'ALREADY_EXISTS',
                'name',
            );
        });

        it('findOne throws NotFoundException for a nonexistent id', async () => {
            await expect(service.findOne(9_999_999)).rejects.toThrow(
                NotFoundException,
            );
        });

        it('update of a nonexistent id is NotFoundException before validating', async () => {
            // a duplicate name: would be a VALIDATION_ERROR if validation ran
            await expect(
                service.update(
                    9_999_999,
                    dto({ name: taken.name, version: 1 }),
                ),
            ).rejects.toThrow(NotFoundException);
        });
    });
}
