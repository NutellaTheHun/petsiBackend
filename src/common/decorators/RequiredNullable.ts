import { applyDecorators } from '@nestjs/common';
import { IsDefined, ValidateIf } from 'class-validator';

/**
 * A nullable field that must still be sent: "must be present; when not null,
 * apply the other validators". Replaces `@IsOptional()` on nullable fields
 * of a full DTO.
 *
 * - missing (`undefined`) fails `isDefined`, a 400 `INVALID_REQUEST`
 * - `null` passes and skips every other validator on the property
 * - any other value is checked by the property's other validators
 *
 * Pair it with `nullable: true` in the property's swagger decorator.
 */
export function RequiredNullable(): PropertyDecorator {
    return applyDecorators(
        ValidateIf((_, value) => value !== null),
        IsDefined(),
    );
}
