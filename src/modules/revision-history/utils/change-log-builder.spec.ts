import {
    buildCreatedChangeLog,
    buildSnapshotUpdatedChangeLog,
    CHANGE_LOG_SCHEMA_VERSION,
    persistedChangeLogToDto,
} from './change-log-builder';

describe('change-log-builder', () => {
    it('persists aggregate counts from a snapshot diff', () => {
        const log = buildSnapshotUpdatedChangeLog(
            [
                {
                    op: 'aggregate',
                    path: 'orderedItems',
                    added: 1,
                    removed: 1,
                    updated: 2,
                },
            ],
            2,
        );
        expect(log.snapshotVersion).toBe(2);
        expect(log.changes).toEqual([
            {
                op: 'aggregate',
                path: 'orderedItems',
                added: 1,
                removed: 1,
                modified: true,
                updated: 2,
            },
        ]);
    });

    it('round-trips persisted JSON to DTO', () => {
        const created = buildCreatedChangeLog({ type: 'user', id: 1 });
        const dto = persistedChangeLogToDto(created);
        expect(dto.kind).toBe('created');
        expect(dto.schemaVersion).toBe(CHANGE_LOG_SCHEMA_VERSION);
        expect(dto.actor?.type).toBe('user');
        expect(dto.actor?.id).toBe(1);
    });
});
