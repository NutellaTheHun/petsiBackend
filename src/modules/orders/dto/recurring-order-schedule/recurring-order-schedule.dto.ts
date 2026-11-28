import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsDate,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsString,
} from 'class-validator';
import {
    RECURRENCE_FREQUENCIES,
    RECURRENCE_TIMEZONES,
} from '../../utils/recurrence-options';

export const RECURRENCE_SCHEDULE_DESCRIPTION =
    'The schedule of a recurring (TEMPLATE) order. An order has at most one schedule, so this object has no id: sending it creates the schedule or replaces the current one in place, null removes the schedule (and clears the occurrence type), and leaving it out keeps the schedule unchanged.';

/**
 * An order's recurrence schedule, as the order's `recurrenceSchedule` field.
 * A single nullable child: no `id`. An object creates or updates the one
 * schedule, `null` removes it, `undefined` leaves it alone. The object is the
 * full schedule: an omitted optional field is absent from the rule. The
 * schedule takes its order's location.
 */
export class RecurringOrderScheduleDto {
    @ApiProperty({
        enum: RECURRENCE_FREQUENCIES,
        description: 'The frequency of the schedule',
        example: 'WEEKLY',
    })
    @IsString()
    @IsNotEmpty()
    @IsIn(RECURRENCE_FREQUENCIES)
    readonly frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

    @ApiProperty({
        description: 'The interval of the schedule',
        example: 1,
        required: false,
    })
    @IsOptional()
    @IsInt()
    readonly interval?: number;

    @ApiProperty({
        description:
            'The days of the week that the schedule is active, values between 0-6',
        example: [0, 1, 2, 3, 4],
        required: false,
    })
    @IsOptional()
    @IsArray()
    @IsInt({ each: true })
    readonly daysOfWeek?: number[];

    @ApiProperty({
        description:
            'The day of the month that the schedule is active, values between 1-31',
        example: 1,
        required: false,
    })
    @IsOptional()
    @IsInt()
    readonly dayOfMonth?: number;

    @ApiProperty({
        description:
            'The month of the year that the schedule is active, values between 1-12',
        example: 1,
        required: false,
    })
    @IsOptional()
    @IsInt()
    readonly monthOfYear?: number;

    @ApiProperty({
        description:
            'The start date of the schedule, maps to DTSTART in the rrule string',
        example: '2026-03-17T15:58:22.212Z',
    })
    @Type(() => Date)
    @IsDate()
    readonly startDate: Date;

    @ApiProperty({
        description:
            'The end date of the schedule, maps to UNTIL in the rrule string',
        example: '2026-03-17T15:58:22.212Z',
        required: false,
    })
    @IsOptional()
    @Type(() => Date)
    @IsDate()
    readonly endDate?: Date;

    @ApiProperty({
        enum: RECURRENCE_TIMEZONES,
        description:
            'The timezone of the schedule, maps to TZID in the rrule string, defaults to America/New_York',
        example: 'America/New_York',
        required: false,
    })
    @IsOptional()
    @IsString()
    @IsIn(RECURRENCE_TIMEZONES)
    readonly timezone?: string;
}
