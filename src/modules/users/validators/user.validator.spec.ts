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
import { Role } from '../../roles/entities/role.entity';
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
            roleIds: [],
        });

        const errors = await validator.validateDto(dto, 'root');
        expect(errors).toBeNull();
    });

    it('fail validate create: name already exists', async () => {
        const dto: CreateUserDto = plainToInstance(CreateUserDto, {
            name: users[0].name,
            password: 'password123',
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

    describe('admin self-protection', () => {
        let adminRole: Role;

        // reloads, so `stored` carries the user's current (eager) roles
        const validateRoles = async (user: User, roleIds: number[]) => {
            const stored = await userRepo.findOneByOrFail({ id: user.id });
            return validator.validateDto(
                userToDto(stored, { roleIds }),
                stored.id,
                stored,
            );
        };

        beforeAll(async () => {
            adminRole = await testingUtil.ensureAdminRole();
        });

        beforeEach(async () => {
            for (const user of [users[0], users[1]]) {
                await userRepo.save({ id: user.id, roles: [adminRole] });
            }
        });

        afterEach(async () => {
            requestContext.setContext({ userId: undefined });
            for (const user of [users[0], users[1]]) {
                await userRepo.save({ id: user.id, roles: [] });
            }
        });

        it('rejects removing your own admin role as CONFLICTING_VALUES on roleIds', async () => {
            requestContext.setContext({ userId: users[0].id });

            const errors = await validateRoles(users[0], []);
            expectValidationErrorSize(errors, 1);
            expectValidationErrorPayload(
                errors,
                [],
                createValidationErrorPayload('CONFLICTING_VALUES', undefined, [
                    'roleIds',
                ]),
            );
        });

        it('accepts keeping your own admin role', async () => {
            requestContext.setContext({ userId: users[0].id });
            expect(await validateRoles(users[0], [adminRole.id])).toBeNull();
        });

        it('accepts removing admin from another admin', async () => {
            requestContext.setContext({ userId: users[1].id });
            expect(await validateRoles(users[0], [])).toBeNull();
        });

        it('accepts removing admin outside a user request (CLI, seed)', async () => {
            expect(await validateRoles(users[0], [])).toBeNull();
        });

        describe('validateRemove', () => {
            it('rejects removing your own account', () => {
                requestContext.setContext({ userId: users[0].id });

                const errors = validator.validateRemove(users[0].id);
                expect(errors?.buildResponse()).toEqual({
                    id: users[0].id,
                    errorPayload: [
                        createValidationErrorPayload(
                            'CONFLICTING_VALUES',
                            undefined,
                            ['id'],
                        ),
                    ],
                });
            });

            it('accepts removing another user', () => {
                requestContext.setContext({ userId: users[1].id });
                expect(validator.validateRemove(users[0].id)).toBeNull();
            });
        });
    });
});
