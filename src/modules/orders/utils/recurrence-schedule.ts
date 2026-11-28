import { EntityManager } from 'typeorm';
import { syncSingleChild } from '../../../common/base/single-child-sync';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RecurringOrderScheduleDto } from '../dto/recurring-order-schedule/recurring-order-schedule.dto';
import { Order } from '../entities/order.entity';
import { RecurringOrderSchedule } from '../entities/recurring-order-schedule.entity';
import { buildRRULEDateString, buildRruleString } from './rrule.util';

export const DEFAULT_RECURRENCE_TIMEZONE = 'America/New_York';

/**
 * The value rules of a recurrence schedule. Errors go on one child entry
 * under `field` (a single nested object: no index, no id).
 */
export function validateRecurrenceSchedule(
    field: string,
    schedule: RecurringOrderScheduleDto,
    errorMap: ValidationErrorMap,
): void {
    const errors = new ValidationErrorMap();

    if (schedule.interval !== undefined && schedule.interval <= 0) {
        errors.addError('OUT_OF_RANGE', undefined, ['interval']);
    }

    if (schedule.daysOfWeek !== undefined) {
        if (schedule.daysOfWeek.length === 0) {
            errors.addError('MISSING_PROPERTY', undefined, ['daysOfWeek']);
        } else if (schedule.daysOfWeek.some((day) => day < 0 || day > 6)) {
            errors.addError('INCONSISTENT_STATE', undefined, ['daysOfWeek']);
        }
    }

    if (
        schedule.dayOfMonth !== undefined &&
        (schedule.dayOfMonth < 1 || schedule.dayOfMonth > 31)
    ) {
        errors.addError('OUT_OF_RANGE', undefined, ['dayOfMonth']);
    }

    if (
        schedule.monthOfYear !== undefined &&
        (schedule.monthOfYear < 1 || schedule.monthOfYear > 12)
    ) {
        errors.addError('OUT_OF_RANGE', undefined, ['monthOfYear']);
    }

    if (
        schedule.endDate !== undefined &&
        (schedule.endDate <= new Date() ||
            schedule.startDate >= schedule.endDate)
    ) {
        errors.addError('OUT_OF_RANGE', undefined, ['endDate']);
    }

    if (!errors.isEmpty()) {
        errorMap.addChild(field, errors);
    }
}

/** Writes a full schedule onto a new or existing schedule row (rule, dates, timezone). */
function applySchedule(
    entity: RecurringOrderSchedule,
    dto: RecurringOrderScheduleDto,
): void {
    entity.rrule = `${buildRRULEDateString(dto.startDate)}\n${buildRruleString(dto)}`;
    entity.startDate = dto.startDate;
    entity.endDate = dto.endDate ?? null;
    entity.timezone = dto.timezone ?? DEFAULT_RECURRENCE_TIMEZONE;
}

/**
 * Syncs an order's recurrence schedule (`syncSingleChild`): an object creates
 * the schedule or updates it in place, `null` deletes it, `undefined` leaves
 * it alone. Updating in place is safe because nothing references a schedule
 * row by id (snapshots store its rule and dates, occurrences link to the
 * template order). A new schedule takes the order's location. Order-level
 * effects of a removal stay with the caller. Nothing is saved.
 */
export async function syncRecurrenceSchedule(
    manager: EntityManager,
    order: Order,
    value: RecurringOrderScheduleDto | null | undefined,
): Promise<RecurringOrderSchedule | null | undefined> {
    return syncSingleChild(manager, {
        childClass: RecurringOrderSchedule,
        parent: order,
        relation: 'recurrenceSchedule',
        current: order.recurrenceSchedule,
        value,
        create: (dto) => {
            const schedule = manager.create(RecurringOrderSchedule, {
                order: { id: order.id },
                locationId: order.locationId,
            });
            applySchedule(schedule, dto);
            return schedule;
        },
        update: (schedule, dto) => applySchedule(schedule, dto),
    });
}
