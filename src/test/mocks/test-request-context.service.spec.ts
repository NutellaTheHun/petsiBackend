import { TestRequestContextService } from './test-request-context.service';

describe('TestRequestContextService', () => {
    let service: TestRequestContextService;

    beforeEach(() => {
        service = new TestRequestContextService();
    });

    it('sets and reads back userId via run', () => {
        service.run(() => {}, { userId: 1 });
        expect(service.get<number>('userId')).toEqual(1);
    });

    it('sets and reads back isOwner and locations via setContext', () => {
        const locations = [{ locationId: 2, roles: ['manager'] }];

        service.setContext({ isOwner: true, locations });

        expect(service.get<boolean>('isOwner')).toEqual(true);
        expect(service.get<typeof locations>('locations')).toEqual(locations);
    });

    it('getRequestId falls back to a stable test id when unset', () => {
        expect(service.getRequestId()).toEqual('test-request-id');
    });
});
