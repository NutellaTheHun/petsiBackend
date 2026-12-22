import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleGuard } from './role.guard';

function buildContext(user: unknown): ExecutionContext {
    const req = { user, params: {}, query: {}, body: {} };
    return {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
            getRequest: () => req,
        }),
    } as unknown as ExecutionContext;
}

describe('RoleGuard', () => {
    let reflector: Reflector;
    let guard: RoleGuard;

    beforeEach(() => {
        reflector = new Reflector();
        guard = new RoleGuard(reflector);
    });

    function mockRoles(roles: string[] | undefined) {
        jest.spyOn(reflector, 'getAllAndOverride').mockImplementation(
            (key: unknown) => (key === 'roles' ? roles : undefined),
        );
    }

    it('allows the request through when no roles are required', () => {
        mockRoles(undefined);
        expect(guard.canActivate(buildContext({ roles: [] }))).toBe(true);
    });

    it('denies the request when there is no authenticated user', () => {
        mockRoles(['admin']);
        expect(guard.canActivate(buildContext(undefined))).toBe(false);
    });

    it('passes when the caller holds one of several required roles', () => {
        mockRoles(['manager', 'admin']);
        expect(
            guard.canActivate(
                buildContext({ isOwner: false, roles: ['staff', 'manager'] }),
            ),
        ).toBe(true);
    });

    it('fails when the caller holds none of the required roles', () => {
        mockRoles(['manager', 'admin']);
        expect(
            guard.canActivate(
                buildContext({ isOwner: false, roles: ['staff'] }),
            ),
        ).toBe(false);
    });

    it('fails when the token carries no roles claim', () => {
        mockRoles(['staff']);
        expect(guard.canActivate(buildContext({ isOwner: false }))).toBe(false);
    });

    it('passes an owner with no roles', () => {
        mockRoles(['admin']);
        expect(
            guard.canActivate(buildContext({ isOwner: true, roles: [] })),
        ).toBe(true);
    });
});
