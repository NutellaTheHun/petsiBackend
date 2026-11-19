import { RequestContextService } from './RequestContextService';

describe('RequestContextService', () => {
    const contextService = new RequestContextService();

    it('sets and reads back userId, isOwner, and locations inside run', () => {
        const locations = [{ locationId: 1, roles: ['manager'] }];
        let seen: unknown[] = [];

        contextService.run(
            () => {
                seen = [
                    contextService.get<number>('userId'),
                    contextService.get<boolean>('isOwner'),
                    contextService.get<typeof locations>('locations'),
                ];
            },
            { userId: 42, isOwner: true, locations },
        );

        expect(seen).toEqual([42, true, locations]);
    });

    it('runWithContext layers values over the outer context', async () => {
        let inner: unknown[] = [];

        await new Promise<void>((resolve, reject) => {
            contextService.run(
                () => {
                    contextService
                        .runWithContext(
                            { isOwner: true, locations: undefined },
                            () => {
                                inner = [
                                    contextService.get<number>('userId'),
                                    contextService.get<boolean>('isOwner'),
                                    contextService.get('locations'),
                                ];
                                return Promise.resolve();
                            },
                        )
                        .then(() => resolve())
                        .catch(reject);
                },
                {
                    userId: 7,
                    isOwner: false,
                    locations: [{ locationId: 3, roles: ['staff'] }],
                },
            );
        });

        // Unset keys show through; a key set to undefined hides the outer value.
        expect(inner).toEqual([7, true, undefined]);
    });
});
