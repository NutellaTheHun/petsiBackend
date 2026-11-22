import { ObjectLiteral } from 'typeorm';
import { ValidatorIdentityBaseInterface } from '../base/validator-identity.base.interface';
import { ValidatorHelper } from './validatator-helper';
import { VALIDATION_ERROR_CODE_LOGGED } from './validation-error-codes';
import {
    expectValidationErrorPayload,
    findValidationErrorResponseByPath,
    ValidationErrorMap,
} from './validation-error';

describe('ValidationErrorMap', () => {
    describe('index keying', () => {
        it('keys a child entry by index and leaves out id', () => {
            const root = new ValidationErrorMap(1);
            const row = ValidationErrorMap.forRow(2);
            row.addError('OUT_OF_RANGE', undefined, ['quantity']);
            root.addChild('orderedItems', row);

            expect(root.buildResponse()).toEqual({
                id: 1,
                nestedErrors: {
                    orderedItems: [
                        {
                            index: 2,
                            errorPayload: [
                                {
                                    errorCode: 'OUT_OF_RANGE',
                                    fields: ['quantity'],
                                },
                            ],
                        },
                    ],
                },
            });
        });

        it('merges entries with the same index and keeps a sparse list', () => {
            const root = new ValidationErrorMap(1);

            const first = ValidationErrorMap.forRow(3, 5012);
            first.addError('INVALID_REFERENCE', undefined, ['id'], {
                value: 5012,
            });
            const second = ValidationErrorMap.forRow(3);
            second.addError('OUT_OF_RANGE', undefined, ['quantity']);
            const other = ValidationErrorMap.forRow(0);
            other.addError('MISSING_PROPERTY', undefined, ['name']);

            root.addChild('orderedItems', first);
            root.addChild('orderedItems', other);
            root.addChild('orderedItems', second);

            const entries = root.buildResponse().nestedErrors!.orderedItems;
            expect(entries.map((e) => e.index)).toEqual([3, 0]);
            expect(entries[0].errorPayload).toHaveLength(2);

            expectValidationErrorPayload(
                root.buildResponse(),
                [{ prop: 'orderedItems', index: 3 }],
                { errorCode: 'OUT_OF_RANGE', fields: ['quantity'] },
            );
        });

        it('merges grandchildren by index under a merged row', () => {
            const root = new ValidationErrorMap(1);

            const a = ValidationErrorMap.forRow(1);
            const aChild = ValidationErrorMap.forRow(0);
            aChild.addError('OUT_OF_RANGE', undefined, ['quantity']);
            a.addChild('containerItems', aChild);

            const b = ValidationErrorMap.forRow(1);
            const bChild = ValidationErrorMap.forRow(0);
            bChild.addError('MISSING_PROPERTY', undefined, ['size']);
            b.addChild('containerItems', bChild);

            root.addChild('orderedItems', a);
            root.addChild('orderedItems', b);

            const grand = findValidationErrorResponseByPath(
                root.buildResponse(),
                [
                    { prop: 'orderedItems', index: 1 },
                    { prop: 'containerItems', index: 0 },
                ],
            );
            expect(grand?.errorPayload).toHaveLength(2);
        });
    });

    describe('indexes on duplicate errors', () => {
        it('reports colliding rows by index, never with ids', () => {
            const root = new ValidationErrorMap(1);
            root.addIndexesError('DUPLICATE_ITEMS', [0, 2], ['sizes']);

            expect(root.buildResponse().errorPayload).toEqual([
                {
                    errorCode: 'DUPLICATE_ITEMS',
                    indexes: [0, 2],
                    fields: ['sizes'],
                },
            ]);
            expect(root.collectLoggedErrors()).toEqual([
                {
                    path: '',
                    code: 'DUPLICATE_ITEMS',
                    fields: ['sizes'],
                    indexes: [0, 2],
                },
            ]);
        });

        it('enforceNoDuplicateRows emits one error per colliding key', () => {
            const helper = new ValidatorHelper<
                ObjectLiteral,
                ValidatorIdentityBaseInterface
            >();
            const root = new ValidationErrorMap(1);
            const rows = [
                { key: 'a' },
                { key: 'b' },
                { key: 'a' },
                { key: null },
                { key: null },
                { key: 'b' },
                { key: 'c' },
            ];

            helper.enforceNoDuplicateRows(rows, (r) => r.key, 'sizes', root);

            expect(root.buildResponse().errorPayload).toEqual([
                {
                    errorCode: 'DUPLICATE_ITEMS',
                    indexes: [0, 2],
                    fields: ['sizes'],
                },
                {
                    errorCode: 'DUPLICATE_ITEMS',
                    indexes: [1, 5],
                    fields: ['sizes'],
                },
            ]);
        });
    });

    describe('logged path', () => {
        it('includes the index and the db id, which the response leaves out', () => {
            const root = new ValidationErrorMap(1);
            const row = ValidationErrorMap.forRow(1, 5012);
            row.addError('INVALID_REFERENCE', undefined, ['menuItemId'], {
                value: 77,
            });
            root.addChild('orderedItems', row);

            expect(root.collectLoggedErrors()).toEqual([
                {
                    path: 'orderedItems[1](id=5012)',
                    code: 'INVALID_REFERENCE',
                    fields: ['menuItemId'],
                    ids: undefined,
                    value: 77,
                },
            ]);

            const body = JSON.stringify(root.buildResponse());
            expect(body).not.toContain('5012');
            expect(body).not.toContain('77');
        });

        it('omits the db id segment for a new row', () => {
            const root = new ValidationErrorMap(1);
            const row = ValidationErrorMap.forRow(0);
            const grand = ValidationErrorMap.forRow(4, 9);
            grand.addError('INCONSISTENT_STATE', undefined, ['size']);
            row.addChild('containerItems', grand);
            root.addChild('orderedItems', row);

            expect(root.collectLoggedErrors().map((e) => e.path)).toEqual([
                'orderedItems[0].containerItems[4](id=9)',
            ]);
        });

        it('keeps the db id when merged from a later entry', () => {
            const root = new ValidationErrorMap(1);
            const first = ValidationErrorMap.forRow(2);
            first.addError('INCONSISTENT_STATE', undefined, ['size']);
            const second = ValidationErrorMap.forRow(2, 31);
            root.addChild('orderedItems', first);
            root.addChild('orderedItems', second);

            expect(root.collectLoggedErrors()[0].path).toBe(
                'orderedItems[2](id=31)',
            );
        });
    });

    describe('dual-key coexistence', () => {
        it('merges, responds and logs a tree with both index and id entries', () => {
            const root = new ValidationErrorMap(1);

            // migrated parent: index-keyed rows
            const sizeA = ValidationErrorMap.forRow(0, 12);
            sizeA.addError('REFERENCE_NOT_FOUND', undefined, ['packageId'], {
                value: 99,
            });
            const sizeB = ValidationErrorMap.forRow(0);
            sizeB.addError('OUT_OF_RANGE', undefined, ['measureAmount']);
            root.addChild('sizes', sizeA);
            root.addChild('sizes', sizeB);

            // unmigrated parent: id-keyed rows, same field to exercise both lookups
            const legacyA = new ValidationErrorMap('c1');
            legacyA.addError('INCONSISTENT_STATE', undefined, ['type']);
            const legacyB = new ValidationErrorMap('c1');
            legacyB.addError('OUT_OF_RANGE', undefined, ['quantity']);
            // an id equal to an index must not merge into the index entry
            const legacyZero = new ValidationErrorMap(0);
            legacyZero.addError('MISSING_PROPERTY', undefined, ['name']);
            root.addChild('sizes', legacyA);
            root.addChild('sizes', legacyB);
            root.addChild('sizes', legacyZero);

            const entries = root.buildResponse().nestedErrors!.sizes;
            expect(entries).toEqual([
                {
                    index: 0,
                    errorPayload: [
                        {
                            errorCode: 'REFERENCE_NOT_FOUND',
                            fields: ['packageId'],
                        },
                        {
                            errorCode: 'OUT_OF_RANGE',
                            fields: ['measureAmount'],
                        },
                    ],
                },
                {
                    id: 'c1',
                    errorPayload: [
                        { errorCode: 'INCONSISTENT_STATE', fields: ['type'] },
                        { errorCode: 'OUT_OF_RANGE', fields: ['quantity'] },
                    ],
                },
                {
                    id: 0,
                    errorPayload: [
                        { errorCode: 'MISSING_PROPERTY', fields: ['name'] },
                    ],
                },
            ]);

            expect(root.collectLoggedErrors().map((e) => e.path)).toEqual([
                'sizes[0](id=12)',
                'sizes[c1]',
            ]);
        });
    });

    describe('IN_USE', () => {
        it('is not logged', () => {
            expect(VALIDATION_ERROR_CODE_LOGGED.IN_USE).toBe(false);

            const root = new ValidationErrorMap(1);
            root.addError('IN_USE', [4, 5], ['sizes']);
            expect(root.collectLoggedErrors()).toEqual([]);
        });
    });
});
