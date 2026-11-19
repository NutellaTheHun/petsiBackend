import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleGuard } from './role.guard';

function buildContext(
    user: unknown,
    request: Record<string, unknown> = {},
): ExecutionContext {
    const req = { user, params: {}, query: {}, body: {}, ...request };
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

    function mockMetadata(
        roles: string[] | undefined,
        locationScope?: { source: string; key: string; optional?: boolean },
    ) {
        jest.spyOn(reflector, 'getAllAndOverride').mockImplementation(
            (key: unknown) => {
                if (key === 'roles') return roles;
                if (key === 'locationScope') return locationScope;
                return undefined;
            },
        );
    }

    it('allows the request through when no roles are required', () => {
        mockMetadata(undefined);
        const context = buildContext({ locations: [] });
        expect(guard.canActivate(context)).toBe(true);
    });

    it('denies the request when there is no authenticated user', () => {
        mockMetadata(['admin']);
        const context = buildContext(undefined);
        expect(guard.canActivate(context)).toBe(false);
    });

    it('any-location check passes when the required role is held at any location', () => {
        mockMetadata(['manager']);
        const context = buildContext({
            isOwner: false,
            locations: [
                { locationId: 1, roles: ['staff'] },
                { locationId: 2, roles: ['manager'] },
            ],
        });
        expect(guard.canActivate(context)).toBe(true);
    });

    it('any-location check fails when the required role is held at no location', () => {
        mockMetadata(['admin']);
        const context = buildContext({
            isOwner: false,
            locations: [{ locationId: 1, roles: ['staff'] }],
        });
        expect(guard.canActivate(context)).toBe(false);
    });

    it('isOwner passes regardless of location, even for a location-scoped route', () => {
        mockMetadata(['admin'], { source: 'params', key: 'locationId' });
        const context = buildContext(
            { isOwner: true, locations: [] },
            { params: { locationId: '99' } },
        );
        expect(guard.canActivate(context)).toBe(true);
    });

    it('location-scoped check passes when the role is held at the acted-on location', () => {
        mockMetadata(['manager'], { source: 'params', key: 'locationId' });
        const context = buildContext(
            {
                isOwner: false,
                locations: [
                    { locationId: 1, roles: ['staff'] },
                    { locationId: 2, roles: ['manager'] },
                ],
            },
            { params: { locationId: '2' } },
        );
        expect(guard.canActivate(context)).toBe(true);
    });

    it('location-scoped check fails when the role is held only at a different location', () => {
        mockMetadata(['manager'], { source: 'params', key: 'locationId' });
        const context = buildContext(
            {
                isOwner: false,
                locations: [{ locationId: 1, roles: ['manager'] }],
            },
            { params: { locationId: '2' } },
        );
        expect(guard.canActivate(context)).toBe(false);
    });

    it('location-scoped check reads the target locationId from the DTO body when configured', () => {
        mockMetadata(['manager'], { source: 'body', key: 'locationId' });
        const context = buildContext(
            {
                isOwner: false,
                locations: [{ locationId: 5, roles: ['manager'] }],
            },
            { body: { locationId: 5 } },
        );
        expect(guard.canActivate(context)).toBe(true);
    });

    it('location-scoped check fails when the target locationId cannot be resolved from the request', () => {
        mockMetadata(['manager'], { source: 'params', key: 'locationId' });
        const context = buildContext(
            {
                isOwner: false,
                locations: [{ locationId: 5, roles: ['manager'] }],
            },
            { params: {} },
        );
        expect(guard.canActivate(context)).toBe(false);
    });

    describe('optional location scope with a nested key', () => {
        const scope = {
            source: 'body',
            key: 'params.locationId',
            optional: true,
        };

        it('checks the role at the nested target location when present', () => {
            mockMetadata(['manager'], scope);
            const user = {
                isOwner: false,
                locations: [
                    { locationId: 1, roles: ['manager'] },
                    { locationId: 2, roles: ['staff'] },
                ],
            };
            expect(
                guard.canActivate(
                    buildContext(user, { body: { params: { locationId: 1 } } }),
                ),
            ).toBe(true);
            expect(
                guard.canActivate(
                    buildContext(user, { body: { params: { locationId: 2 } } }),
                ),
            ).toBe(false);
        });

        it('falls back to the any-location role check when the target is absent', () => {
            mockMetadata(['manager'], scope);
            const manager = {
                isOwner: false,
                locations: [{ locationId: 1, roles: ['manager'] }],
            };
            const staff = {
                isOwner: false,
                locations: [{ locationId: 1, roles: ['staff'] }],
            };
            expect(guard.canActivate(buildContext(manager, { body: {} }))).toBe(
                true,
            );
            expect(
                guard.canActivate(
                    buildContext(staff, { body: { params: {} } }),
                ),
            ).toBe(false);
        });
    });

    describe('location scope without required roles', () => {
        it('passes when the caller is assigned to the target location, with any role', () => {
            mockMetadata(undefined, { source: 'body', key: 'locationId' });
            const context = buildContext(
                {
                    isOwner: false,
                    locations: [{ locationId: 5, roles: ['staff'] }],
                },
                { body: { locationId: 5 } },
            );
            expect(guard.canActivate(context)).toBe(true);
        });

        it('fails when the caller is not assigned to the target location', () => {
            mockMetadata(undefined, { source: 'body', key: 'locationId' });
            const context = buildContext(
                {
                    isOwner: false,
                    locations: [{ locationId: 5, roles: ['manager'] }],
                },
                { body: { locationId: 6 } },
            );
            expect(guard.canActivate(context)).toBe(false);
        });

        it('fails when the target locationId cannot be resolved', () => {
            mockMetadata(undefined, { source: 'body', key: 'locationId' });
            const context = buildContext(
                {
                    isOwner: false,
                    locations: [{ locationId: 5, roles: ['manager'] }],
                },
                { body: {} },
            );
            expect(guard.canActivate(context)).toBe(false);
        });

        it('passes an owner with no location assignments', () => {
            mockMetadata(undefined, { source: 'body', key: 'locationId' });
            const context = buildContext(
                { isOwner: true, locations: [] },
                { body: { locationId: 6 } },
            );
            expect(guard.canActivate(context)).toBe(true);
        });

        it('denies an unauthenticated request', () => {
            mockMetadata(undefined, { source: 'body', key: 'locationId' });
            const context = buildContext(undefined, {
                body: { locationId: 5 },
            });
            expect(guard.canActivate(context)).toBe(false);
        });
    });
});
