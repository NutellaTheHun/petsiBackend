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
import { CreateUserDto } from '../dto/create-user.dto';
import { userToDto } from '../utils/entity-transformers/user.dto.transformer';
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
    let users: User[];

    beforeAll(async () => {
        const module: TestingModule = await getUserTestingModule();
        testingUtil = module.get<UserTestUtil>(UserTestUtil);
        validator = module.get<UserValidator>(UserValidator);
        userRepo = module.get(getRepositoryToken(User));
        requestContext = module.get<TestRequestContextService>(
            RequestContextService,
        );

        ({ users } = await testingUtil.seedUsers(P));
    });

    afterAll(async () => {
        await userRepo.delete(users.map((u) => u.id));
    });

    beforeEach(() => {
        requestContext.setContext({ isOwner: false });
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
            isOwner: false,
            roleIds: [],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: CreateUserDto = plainToInstance(CreateUserDto, {
            name: users[0].name,
            password: 'password123',
            isOwner: false,
            email: null,
            roleIds: [],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    it('fail validate create: an unknown role id is REFERENCE_NOT_FOUND on roleIds', async () => {
        const dto: CreateUserDto = plainToInstance(CreateUserDto, {
            name: `${P}-unknown-role-user`,
            password: 'password123',
            isOwner: false,
            email: null,
            roleIds: [9_999_999],
        });

        const errors = await validator.validateDto(dto, 'root');
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('REFERENCE_NOT_FOUND', undefined, [
                'roleIds',
            ]),
        );
    });

    // Update Validation Tests
    it('successfully validate update: no validation errors', async () => {
        const userToUpdate = await userRepo.findOneOrFail({
            where: { id: users[0].id },
        });

        const errors = await validator.validateDto(
            userToDto(userToUpdate, { name: `${P}-updated-user-name` }),
            userToUpdate.id,
            userToUpdate,
        );
        expect(errors).toBeNull();
    });

    it('fail validate update: name already exists', async () => {
        const userToUpdate = await userRepo.findOneByOrFail({
            id: users[0].id,
        });
        const existingUser = users[1];

        const errors = await validator.validateDto(
            userToDto(userToUpdate, { name: existingUser.name }),
            userToUpdate.id,
            userToUpdate,
        );
        expectValidationErrorSize(errors, 1);
        expectValidationErrorPayload(
            errors,
            [],
            createValidationErrorPayload('ALREADY_EXISTS', undefined, ['name']),
        );
    });

    describe('owner flag', () => {
        // "Last owner" is global, so owners elsewhere in the shared test DB
        // are cleared for the duration and restored afterwards.
        let restoreOwners: () => Promise<void>;

        beforeAll(async () => {
            restoreOwners = await testingUtil.suspendOtherOwners(
                users.map((u) => u.id),
            );
        });

        afterAll(async () => {
            await restoreOwners();
        });

        const createDto = (isOwner: boolean) =>
            plainToInstance(CreateUserDto, {
                name: `${P}-owner-flag-new`,
                password: 'password123',
                email: null,
                isOwner,
                roleIds: [],
            });
        // reloads, since the tests flip isOwner on the stored rows
        const validateUpdate = async (user: User, isOwner: boolean) => {
            const stored = await userRepo.findOneByOrFail({ id: user.id });
            return validator.validateDto(
                userToDto(stored, { isOwner }),
                stored.id,
                stored,
            );
        };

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
            expectImmutableOwnerFlag(await validateUpdate(users[0], true));
        });

        it('rejects a non-owner clearing the flag on update', async () => {
            await userRepo.update([users[0].id, users[1].id], {
                isOwner: true,
            });
            expectImmutableOwnerFlag(await validateUpdate(users[0], false));
        });

        it('accepts a non-owner echoing the current value', async () => {
            expect(
                await validator.validateDto(createDto(false), 'root'),
            ).toBeNull();
            expect(await validateUpdate(users[0], false)).toBeNull();

            await userRepo.update(users[1].id, { isOwner: true });
            expect(await validateUpdate(users[1], true)).toBeNull();
        });

        it('accepts an owner setting the flag on create and update', async () => {
            requestContext.setContext({ isOwner: true });
            expect(
                await validator.validateDto(createDto(true), 'root'),
            ).toBeNull();
            expect(await validateUpdate(users[0], true)).toBeNull();
        });

        it('rejects clearing the flag on the last owner', async () => {
            await userRepo.update(users[0].id, { isOwner: true });
            requestContext.setContext({ isOwner: true });

            const errors = await validateUpdate(users[0], false);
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

            expect(await validateUpdate(users[0], false)).toBeNull();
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
