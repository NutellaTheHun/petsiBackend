import { diffSnapshots } from './snapshot-diff';

describe('diffSnapshots', () => {
    it('ignores a version bump on its own', () => {
        expect(
            diffSnapshots(
                { version: 1, name: 'a', items: [{ id: 1, qty: 2 }] },
                { version: 2, name: 'a', items: [{ id: 1, qty: 2 }] },
            ),
        ).toEqual([]);
    });

    it('still reports real changes next to a version bump', () => {
        expect(
            diffSnapshots({ version: 1, name: 'a' }, { version: 2, name: 'b' }),
        ).toEqual([{ op: 'scalar', path: 'name', from: 'a', to: 'b' }]);
    });
});
