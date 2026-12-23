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

    it('sets and reads back userId and roles via setContext', () => {
        const roles = ['manager'];

        service.setContext({ userId: 7, roles });

        expect(service.get<number>('userId')).toEqual(7);
        expect(service.get<string[]>('roles')).toEqual(roles);
    });

    it('getRequestId falls back to a stable test id when unset', () => {
        expect(service.getRequestId()).toEqual('test-request-id');
    });
});
