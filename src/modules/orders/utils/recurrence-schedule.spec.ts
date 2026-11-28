import { plainToInstance } from 'class-transformer';
import {
    ValidationErrorMap,
    ValidationErrorResponse,
} from '../../../common/validation/validation-error';
import { RecurringOrderScheduleDto } from '../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { validateRecurrenceSchedule } from './recurrence-schedule';

const daysFromNow = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d;
};

/** The schedule's errors, as the client sees them under `recurrenceSchedule`. */
function scheduleErrors(
    fields: Partial<RecurringOrderScheduleDto>,
): ValidationErrorResponse['errorPayload'] {
    const errorMap = new ValidationErrorMap();
    validateRecurrenceSchedule(
        'recurrenceSchedule',
        plainToInstance(RecurringOrderScheduleDto, {
            frequency: 'WEEKLY',
            startDate: new Date(),
            ...fields,
        }),
        errorMap,
    );
    if (errorMap.isEmpty()) return undefined;
    const [entry] = errorMap.buildResponse().nestedErrors!.recurrenceSchedule;
    // a single nested object: neither index nor id
    expect(entry.index).toBeUndefined();
    expect(entry.id).toBeUndefined();
    return entry.errorPayload;
}

const error = (errorCode: string, field: string): unknown =>
    expect.objectContaining({ errorCode, fields: [field] });

describe('validateRecurrenceSchedule', () => {
    it('passes a valid schedule', () => {
        expect(
            scheduleErrors({
                interval: 1,
                daysOfWeek: [1],
                endDate: daysFromNow(3),
                timezone: 'America/New_York',
            }),
        ).toBeUndefined();
    });

    it('rejects a non-positive interval', () => {
        expect(scheduleErrors({ interval: -1 })).toEqual([
            error('OUT_OF_RANGE', 'interval'),
        ]);
    });

    it('rejects a day of week outside 0-6', () => {
        expect(scheduleErrors({ daysOfWeek: [7] })).toEqual([
            error('INCONSISTENT_STATE', 'daysOfWeek'),
        ]);
    });

    it('rejects empty days of week', () => {
        expect(scheduleErrors({ daysOfWeek: [] })).toEqual([
            error('MISSING_PROPERTY', 'daysOfWeek'),
        ]);
    });

    it('rejects a day of month outside 1-31', () => {
        expect(scheduleErrors({ dayOfMonth: 32 })).toEqual([
            error('OUT_OF_RANGE', 'dayOfMonth'),
        ]);
    });

    it('rejects a month outside 1-12', () => {
        expect(scheduleErrors({ monthOfYear: 13 })).toEqual([
            error('OUT_OF_RANGE', 'monthOfYear'),
        ]);
    });

    it('rejects an end date before the start date', () => {
        expect(
            scheduleErrors({
                startDate: daysFromNow(3),
                endDate: daysFromNow(2),
            }),
        ).toEqual([error('OUT_OF_RANGE', 'endDate')]);
    });

    it('rejects an end date in the past', () => {
        expect(
            scheduleErrors({
                startDate: daysFromNow(-3),
                endDate: daysFromNow(-1),
            }),
        ).toEqual([error('OUT_OF_RANGE', 'endDate')]);
    });
});
