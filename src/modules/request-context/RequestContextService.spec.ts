import { RequestContextService } from './RequestContextService';

describe('RequestContextService', () => {
    const contextService = new RequestContextService();

    it('sets and reads back userId, squareSystemWriter, and roles inside run', () => {
        const roles = ['manager'];
        let seen: unknown[] = [];

        contextService.run(
            () => {
                seen = [
                    contextService.get<number>('userId'),
                    contextService.get<boolean>('squareSystemWriter'),
                    contextService.get<string[]>('roles'),
                ];
            },
            { userId: 42, squareSystemWriter: true, roles },
        );

        expect(seen).toEqual([42, true, roles]);
    });

    it('runWithContext layers values over the outer context', async () => {
        let inner: unknown[] = [];

        await new Promise<void>((resolve, reject) => {
            contextService.run(
                () => {
                    contextService
                        .runWithContext(
                            { squareSystemWriter: true, roles: undefined },
                            () => {
                                inner = [
                                    contextService.get<number>('userId'),
                                    contextService.get<boolean>(
                                        'squareSystemWriter',
                                    ),
                                    contextService.get('roles'),
                                ];
                                return Promise.resolve();
                            },
                        )
                        .then(() => resolve())
                        .catch(reject);
                },
                {
                    userId: 7,
                    roles: ['staff'],
                },
            );
        });

        // Unset keys show through; a key set to undefined hides the outer value.
        expect(inner).toEqual([7, true, undefined]);
    });
});
