import { plainToInstance } from 'class-transformer';
import { RecurringOrderScheduleDto } from '../../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { RecurringOrderScheduleResponseDto } from '../../dto/recurring-order-schedule/recurring-order-schedule-response.dto';
import { RecurringOrderSchedule } from '../../entities/recurring-order-schedule.entity';
import { parseRruleString } from '../rrule.util';

/**
 * The schedule DTO echoing the stored schedule, with `merge` on top. The
 * rule's parts come from the rrule; the dates come from their columns, and
 * the timezone from the rrule (absent when the rule has none), so sending
 * the echo back rebuilds the same rrule and writes no revision.
 */
export function recurringOrderScheduleToDto(
    schedule: RecurringOrderSchedule,
    merge?: Partial<RecurringOrderScheduleDto>,
): RecurringOrderScheduleDto {
    const {
        frequency,
        interval,
        daysOfWeek,
        dayOfMonth,
        monthOfYear,
        timezone,
    } = parseRruleString(schedule.rrule);

    return plainToInstance(RecurringOrderScheduleDto, {
        frequency,
        interval,
        daysOfWeek,
        dayOfMonth,
        monthOfYear,
        startDate: schedule.startDate,
        endDate: schedule.endDate ?? undefined,
        timezone,
        ...merge,
    });
}

export function recurringOrderScheduleToResponseDto(
    recurringOrderSchedule: RecurringOrderSchedule,
): RecurringOrderScheduleResponseDto {
    const {
        frequency,
        interval,
        daysOfWeek,
        dayOfMonth,
        monthOfYear,
        startDate,
        endDate,
        timezone,
    } = parseRruleString(recurringOrderSchedule.rrule);

    return plainToInstance(RecurringOrderScheduleResponseDto, {
        id: recurringOrderSchedule.id,
        frequency,
        interval,
        daysOfWeek,
        dayOfMonth,
        monthOfYear,
        startDate,
        endDate,
        timezone,
    });
}
