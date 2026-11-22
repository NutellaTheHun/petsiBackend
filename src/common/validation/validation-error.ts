import {
    VALIDATION_ERROR_CODE_LOGGED,
    ValidationErrorCode,
} from './validation-error-codes';

/**
 * Response object to be returned to the client. A translated version of ValidationErrorMap.
 */
export type ValidationErrorResponse = {
    /** Transitional: db id or `createId` of a child entry from an unmigrated parent. */
    id?: string | number;
    /** Position of the row in the incoming array (child entries of migrated parents). */
    index?: number;
    errorPayload?: ValidationErrorPayload[];
    nestedErrors?: Record<string, ValidationErrorResponse[]>;
};

/**
 * Actual error information to be returned to the client. Must contain an error code and fields must be atleast a size of 1.
 */
export type ValidationErrorPayload = {
    errorCode: ValidationErrorCode;
    ids?: (string | number)[];
    /** Positions in the incoming array of the rows involved (e.g. colliding duplicates). Never mixed with `ids`. */
    indexes?: number[];
    fields?: string[];
};

export function createValidationErrorPayload(
    errorCode: ValidationErrorCode,
    ids?: (string | number)[],
    fields?: string[],
    indexes?: number[],
): ValidationErrorPayload {
    if (fields && fields.length === 0) {
        throw new Error('Fields cannot be empty');
    }
    if (indexes && indexes.length === 0) {
        throw new Error('Indexes cannot be empty');
    }
    if (ids && indexes) {
        throw new Error('An error carries ids or indexes, never both');
    }
    const payload: ValidationErrorPayload = { errorCode, ids, fields };
    if (indexes) {
        payload.indexes = indexes;
    }
    return payload;
}

/**
 * Log-only context attached to an error, e.g. the identifier a reference check looked up.
 * Never part of the client response; only `GlobalHttpExceptionFilter` reads it.
 */
export type ValidationLogContext = { value: string | number };

/** An error as stored in the map: the client payload plus optional log-only context. */
export type StoredValidationError = ValidationErrorPayload & {
    logContext?: ValidationLogContext;
};

/** One logged (anomalous) error, flattened with its path in the tree. */
export type LoggedValidationError = {
    /**
     * Nested segments joined by `.`; empty for errors on the root entity. An index-keyed
     * entry reads `prop[index]`, plus `(id=<db id>)` when the row has one
     * (`orderedItems[1](id=5012)`). An id-keyed (transitional) entry reads `prop[id]`, and an
     * entry with neither (a single nested object, e.g. a count row's `newItemSize`) reads `prop`.
     */
    path: string;
    code: ValidationErrorCode;
    fields?: string[];
    ids?: (string | number)[];
    indexes?: number[];
    value?: string | number;
};

export class ValidationErrorMap {
    /**
     * Nested ValidationErrorMap objects, key is property, ValidationErrorMap array is resulting validation errors for that property from its validator.
     */
    private children?: Map<string, ValidationErrorMap[]>;
    /**
     * id to identify entity who errs pertains to. On a child entry this is the
     * transitional id keying (unmigrated parents); index-keyed entries leave it unset.
     */
    id?: string | number;
    /**
     * Position of the row in the incoming array. Set on child entries of migrated
     * parents (see `forRow`); the root has none.
     */
    index?: number;
    /** Db id of an index-keyed row, log-only: appears in logged paths, never in the response. */
    private rowDbId?: number;
    /**
     * Actual errors resulting from validation, contains error code, ids associated with error, and fields associated with error.
     */
    errors?: StoredValidationError[];

    constructor(id?: string | number, errs?: StoredValidationError[]) {
        this.id = id;
        this.errors = errs;
    }

    /**
     * A child entry keyed by the row's position in the incoming array.
     * @param index the row's index in the array, as received
     * @param dbId the row's db id when it updates an existing child; log-only
     */
    public static forRow(index: number, dbId?: number): ValidationErrorMap {
        const map = new ValidationErrorMap();
        map.index = index;
        if (dbId !== undefined) {
            map.rowDbId = dbId;
        }
        return map;
    }

    /**
     * Adds a child map under `field`. A child with the same index (or, for
     * transitional id-keyed entries, the same id) as one already under `field`
     * is merged into it, so each nested row appears once in the tree.
     */
    public addChild(field: string, child: ValidationErrorMap) {
        if (!this.children) {
            this.children = new Map();
        }
        const list = this.children.get(field) ?? [];
        let existing: ValidationErrorMap | undefined;
        if (child.index !== undefined) {
            existing = list.find((c) => c.index === child.index);
        } else if (child.id !== undefined) {
            existing = list.find(
                (c) => c.index === undefined && c.id === child.id,
            );
        }
        if (existing) {
            existing.merge(child);
        } else {
            list.push(child);
        }
        this.children.set(field, list);
    }

    private merge(other: ValidationErrorMap) {
        if (this.rowDbId === undefined && other.rowDbId !== undefined) {
            this.rowDbId = other.rowDbId;
        }
        if (other.errors?.length) {
            this.errors = [...(this.errors ?? []), ...other.errors];
        }
        for (const [field, children] of other.children?.entries() ?? []) {
            for (const child of children) {
                this.addChild(field, child);
            }
        }
    }

    public addChildren(field: string, children: ValidationErrorMap[]) {
        if (!this.children) {
            this.children = new Map();
        }
        const list = this.children.get(field) ?? [];
        list.push(...children);
        this.children.set(field, list);
    }

    public addError(
        errorCode: ValidationErrorCode,
        ids?: (string | number)[],
        fields?: string[],
        logContext?: ValidationLogContext,
    ) {
        const newError: StoredValidationError = createValidationErrorPayload(
            errorCode,
            ids,
            fields,
        );
        if (logContext) {
            newError.logContext = logContext;
        }
        this.pushError(newError);
    }

    /**
     * Adds an error about rows identified by their positions in the incoming array
     * (e.g. `DUPLICATE_ITEMS` on colliding rows). The client sees `indexes`, never ids.
     */
    public addIndexesError(
        errorCode: ValidationErrorCode,
        indexes: number[],
        fields?: string[],
    ) {
        this.pushError(
            createValidationErrorPayload(errorCode, undefined, fields, indexes),
        );
    }

    private pushError(error: StoredValidationError) {
        if (this.errors) {
            this.errors.push(error);
        } else {
            this.errors = [error];
        }
    }

    public isEmpty(): boolean {
        const hasErrs = !!this.errors && this.errors.length > 0;
        const hasChildren = !!this.children && this.children.size > 0;
        return !hasErrs && !hasChildren;
    }

    /**
     *
     * @returns ValidationErrorResponse object containing id, errs, and errors. A object more suitable for returning to the client.
     */
    public buildResponse(): ValidationErrorResponse {
        const result: ValidationErrorResponse = {};

        // an index-keyed entry exposes only its index; its db id is log-only
        if (this.index !== undefined) {
            result.index = this.index;
        } else if (this.id !== undefined) {
            result.id = this.id;
        }

        if (this.errors) {
            // log-only context never reaches the client
            result.errorPayload = this.errors.map(
                ({ errorCode, ids, fields, indexes }) => {
                    const payload: ValidationErrorPayload = {
                        errorCode,
                        ids,
                        fields,
                    };
                    if (indexes) {
                        payload.indexes = indexes;
                    }
                    return payload;
                },
            );
        }

        if (this.children && this.children.size > 0) {
            const errors: Record<string, ValidationErrorResponse[]> = {};

            for (const [field, children] of this.children.entries()) {
                errors[field] = children.map((child) => child.buildResponse());
            }

            result.nestedErrors = errors;
        }

        return result;
    }

    /**
     * Flattens the tree into the errors whose code is classified as logged
     * (see `VALIDATION_ERROR_CODE_LOGGED`), with their log-only context.
     * @param path path of this map within the root tree, used when recursing
     */
    public collectLoggedErrors(path = ''): LoggedValidationError[] {
        const result: LoggedValidationError[] = [];

        for (const err of this.errors ?? []) {
            if (!VALIDATION_ERROR_CODE_LOGGED[err.errorCode]) continue;
            const logged: LoggedValidationError = {
                path,
                code: err.errorCode,
                fields: err.fields,
                ids: err.ids,
                value: err.logContext?.value,
            };
            if (err.indexes) {
                logged.indexes = err.indexes;
            }
            result.push(logged);
        }

        for (const [field, children] of this.children?.entries() ?? []) {
            for (const child of children) {
                const segment = child.pathSegment(field);
                result.push(
                    ...child.collectLoggedErrors(
                        path ? `${path}.${segment}` : segment,
                    ),
                );
            }
        }

        return result;
    }

    private pathSegment(field: string): string {
        // a single nested object (not an array row) is just its field
        if (this.index === undefined && this.id === undefined) {
            return field;
        }
        if (this.index === undefined) {
            return `${field}[${this.id}]`;
        }
        const dbId = this.rowDbId !== undefined ? `(id=${this.rowDbId})` : '';
        return `${field}[${this.index}]${dbId}`;
    }
}

// Helper functions to make testing easier

export type ErrorSelector =
    | { prop: string }
    | { prop: string; id?: string | number }
    | { prop: string; index: number };

export function findValidationErrorResponseByPath(
    root: ValidationErrorResponse | null | undefined,
    path: ErrorSelector[],
): ValidationErrorResponse | null {
    if (!root) return null;

    let current: ValidationErrorResponse = root;

    for (const selector of path) {
        let next = current.nestedErrors?.[selector.prop] ?? [];

        if (next.length === 0) return null;

        if ('index' in selector) {
            next = next.filter((err) => err.index === selector.index);
            if (next.length === 0) return null;
        } else if ('id' in selector && selector.id !== undefined) {
            next = next.filter((err) => err.id === selector.id);
            if (next.length === 0) return null;
        }

        current = next[0];
    }

    return current;
}

export function findValidationErrors(
    root: ValidationErrorResponse | null,
    path: ErrorSelector[],
): ValidationErrorPayload[] | null {
    const errResponse = findValidationErrorResponseByPath(root, path);

    return errResponse?.errorPayload ?? null;
}

export function expectValidationErrorPayload(
    root: ValidationErrorResponse | null,
    path: ErrorSelector[],
    payload: ValidationErrorPayload,
) {
    const errors = findValidationErrors(root, path);
    expect(errors).toContainEqual(payload);
}

export function expectValidationErrorCode(
    root: ValidationErrorResponse | null,
    path: ErrorSelector[],
    errorCode: ValidationErrorCode,
) {
    const errors = findValidationErrors(root, path);
    expect(errors).toBeTruthy();
    expect(errors!.some((e) => e.errorCode === errorCode)).toBe(true);
}

export function expectValidationErrorSize(
    root: ValidationErrorResponse | null,
    size: number,
) {
    const result = getValidationErrorSize(root);
    if (result !== size) {
        console.log(
            `Validation error size mismatch: Error Tree: ${JSON.stringify(root)}`,
        );
    }
    expect(result).toBe(size);
}

function getValidationErrorSize(root: ValidationErrorResponse | null): number {
    let count = 0;
    if (root?.errorPayload?.length) {
        count += root.errorPayload.length;
    }
    if (root?.nestedErrors) {
        for (const errResponseArray of Object.values(root.nestedErrors)) {
            for (const errResponse of errResponseArray) {
                count += getValidationErrorSize(errResponse);
            }
        }
    }
    return count;
}
