import { plainToInstance, Type } from 'class-transformer';
import { IsInt, IsString, ValidateNested, validate } from 'class-validator';
import { RequiredNullable } from './RequiredNullable';

class ChildDto {
    @IsString()
    label: string;
}

class ProbeDto {
    @RequiredNullable()
    @IsInt()
    count: number | null;

    @RequiredNullable()
    @ValidateNested()
    @Type(() => ChildDto)
    child: ChildDto | null;
}

async function failedConstraints(
    body: Record<string, unknown>,
): Promise<Record<string, string[]>> {
    const errors = await validate(plainToInstance(ProbeDto, body));
    const result: Record<string, string[]> = {};
    for (const error of errors) {
        result[error.property] = [
            ...Object.keys(error.constraints ?? {}),
            ...(error.children ?? []).flatMap((c) =>
                Object.keys(c.constraints ?? {}).map(
                    (k) => `${c.property}.${k}`,
                ),
            ),
        ];
    }
    return result;
}

describe('@RequiredNullable', () => {
    it('fails a missing property', async () => {
        const errors = await failedConstraints({});
        expect(errors.count).toContain('isDefined');
        expect(errors.child).toContain('isDefined');
    });

    it('passes null', async () => {
        expect(await failedConstraints({ count: null, child: null })).toEqual(
            {},
        );
    });

    it('passes a valid non-null value', async () => {
        expect(
            await failedConstraints({ count: 3, child: { label: 'a' } }),
        ).toEqual({});
    });

    it('checks a present non-null value with the other validators', async () => {
        const errors = await failedConstraints({
            count: 'three',
            child: { label: 4 },
        });
        expect(errors.count).toEqual(['isInt']);
        expect(errors.child).toEqual(['label.isString']);
    });
});
