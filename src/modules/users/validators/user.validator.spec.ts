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
import { RequestContextService } from '../../request-context/RequestContextService';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateUserDto } from '../dto/update-user.dto';
import { User } from '../entities/user.entities';
import { UserTestUtil } from '../utils/user-test.util';
import { getUserTestingModule } from '../utils/user-testing-module';
import { UserValidator } from './user.validator';

const P = `t${Date.now()}`;

describe('user validator', () => {
    let testingUtil: UserTestUtil;
    let testCtx: DatabaseTestContext;
    let requestContext: TestRequestContextService;

    let validator: UserValidator;
    let userRepo: Repository<User>;
    let tenantRepo: Repository<Tenant>;

    // Own tenant, so the "last owner" count isn't affected by other specs' users.
    let tenant: Tenant;
    let users: User[];

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        testingUtil = module.get<UserTestUtil>(UserTestUtil);
        validator = module.get<UserValidator>(UserValidator);
        userRepo = module.get(getRepositoryToken(User));
        tenantRepo = module.get(getRepositoryToken(Tenant));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        tenant = await tenantRepo.save({
            name: `${P}-tenant`,
            subdomain: `${P}-user-validator`,
        });
        ({ users } = await testingUtil.seedUsers(P, tenant.id));
    });

    afterAll(async () => {
        await userRepo.delete(users.map((u) => u.id));
        await tenantRepo.delete(tenant.id);
    });

    beforeEach(() => {
        requestContext.setContext({ tenantId: tenant.id, isOwner: false });
    });

    beforeEach(() => {
        testCtx = new DatabaseTestContext();
    });

    afterEach(async () => {
        await testCtx.executeCleanupFunctions();
    });

    // Create Validation Tests
    it('successfully validate create: no validation errors', async () => {
        const dto: CreateUserDto = plainToInstance(CreateUserDto, {
            name: `${P}-new-user-name`,
            password: 'password123',
            email: null,
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: CreateUserDto = plainToInstance(CreateUserDto, {
            name: users[0].name,
            password: 'password123',
            email: null,
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    // Update Validation Tests
    it('successfully validate update: no validation errors', async () => {
        const userToUpdate = await userRepo.findOneOrFail({
            where: { id: users[0].id },
        });

        const dto: UpdateUserDto = plainToInstance(UpdateUserDto, {
            name: `${P}-updated-user-name`,
            email: userToUpdate.email ?? null,
        });

        const errors = await validator.validateDto(dto, userToUpdate.id);
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const userToUpdate = users[0];
        const existingUser = users[1];

        const dto: UpdateUserDto = plainToInstance(UpdateUserDto, {
            name: existingUser.name,
            email: userToUpdate.email ?? null,
        });

        const errors = await validator.validateDto(dto, userToUpdate.id);
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    describe('owner flag', () => {
        const createDto = (isOwner: boolean) =>
            plainToInstance(CreateUserDto, {
                name: `${P}-owner-flag-new`,
                password: 'password123',
                email: null,
                isOwner,
            });
        const updateDto = (user: User, isOwner: boolean) =>
            plainToInstance(UpdateUserDto, { name: user.name, isOwner });

        const expectImmutableOwnerFlag = (
            errors: Awaited<ReturnType<UserValidator['validateDto']>>,
        ) => {
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('IMMUTABLE_FIELD', undefined, [
                    'isOwner',
                ]),
            );
        };

        afterEach(async () => {
            await userRepo.update(
                users.map((u) => u.id),
                { isOwner: false },
            );
        });

        it('rejects a non-owner setting the flag on create', async () => {
            expectImmutableOwnerFlag(
                await validator.validateDto(createDto(true), 'root'),
            );
        });

        it('rejects a non-owner setting the flag on update', async () => {
            expectImmutableOwnerFlag(
                await validator.validateDto(
                    updateDto(users[0], true),
                    users[0].id,
                ),
            );
        });

        it('rejects a non-owner clearing the flag on update', async () => {
            await userRepo.update([users[0].id, users[1].id], {
                isOwner: true,
            });
            expectImmutableOwnerFlag(
                await validator.validateDto(
                    updateDto(users[0], false),
                    users[0].id,
                ),
            );
        });

        it('accepts a non-owner echoing the current value', async () => {
            expect(
                await validator.validateDto(createDto(false), 'root'),
            ).toBeNull();
            expect(
                await validator.validateDto(
                    updateDto(users[0], false),
                    users[0].id,
                ),
            ).toBeNull();

            await userRepo.update(users[1].id, { isOwner: true });
            expect(
                await validator.validateDto(
                    updateDto(users[1], true),
                    users[1].id,
                ),
            ).toBeNull();
        });

        it('accepts an owner setting the flag on create and update', async () => {
            requestContext.setContext({ isOwner: true });
            expect(
                await validator.validateDto(createDto(true), 'root'),
            ).toBeNull();
            expect(
                await validator.validateDto(
                    updateDto(users[0], true),
                    users[0].id,
                ),
            ).toBeNull();
        });

        it('rejects clearing the flag on the last owner', async () => {
            await userRepo.update(users[0].id, { isOwner: true });
            requestContext.setContext({ isOwner: true });

            const errors = await validator.validateDto(
                updateDto(users[0], false),
                users[0].id,
            );
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                    'isOwner',
                ]),
            );
        });

        it('accepts clearing the flag when another owner exists', async () => {
            await userRepo.update([users[0].id, users[1].id], {
                isOwner: true,
            });
            requestContext.setContext({ isOwner: true });

            expect(
                await validator.validateDto(
                    updateDto(users[0], false),
                    users[0].id,
                ),
            ).toBeNull();
        });

        describe('validateRemove', () => {
            it('rejects removing the last owner', async () => {
                await userRepo.update(users[0].id, { isOwner: true });

                const errors = await validator.validateRemove(users[0].id);
                expect(errors?.buildResponse()).toEqual({
                    id: users[0].id,
                    errorPayload: [
                        createValidationErrorPayload(
                            'CONFLICTING_VALUES',
                            undefined,
                            ['isOwner'],
                        ),
                    ],
                });
            });

            it('accepts removing an owner when another owner exists', async () => {
                await userRepo.update([users[0].id, users[1].id], {
                    isOwner: true,
                });
                expect(await validator.validateRemove(users[0].id)).toBeNull();
            });

            it('accepts removing a non-owner', async () => {
                expect(await validator.validateRemove(users[0].id)).toBeNull();
            });
        });
    });
});
