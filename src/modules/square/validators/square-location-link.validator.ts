import { Injectable } from '@nestjs/common';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import {
    SquareLocationLink,
    SquarePickupHandling,
} from '../entities/square-location-link.entity';

/** A location link's pickup rule as it would be saved. */
export interface SquarePickupRule {
    pickupHandling: SquarePickupHandling;
    deliveryAddressOverride: string | null;
}

/**
 * The address a `deliver_to_spot` link delivers to: the override, else the
 * synced Square address; null when neither is set (blank counts as unset).
 */
export function pickupDestinationAddress(
    link: Pick<SquareLocationLink, 'squareAddress'>,
    rule: Pick<SquarePickupRule, 'deliveryAddressOverride'>,
): string | null {
    const address = (
        rule.deliveryAddressOverride ?? link.squareAddress
    )?.trim();
    return address ? address : null;
}

/**
 * Save-time rules for a location link's pickup rule. Link tables aren't
 * `EntityBase`s, so this isn't a `ValidatorBase`; it builds the same
 * `ValidationErrorMap` tree, which the caller throws as a
 * `ValidationException`. Enabling a link doesn't run it.
 */
@Injectable()
export class SquareLocationLinkValidator {
    /**
     * Null when the rule can be saved: `deliver_to_spot` needs a destination
     * (`MISSING_PROPERTY` on `deliveryAddressOverride` otherwise), which
     * covers both choosing the rule and clearing the override under it.
     */
    validatePickupRule(
        link: SquareLocationLink,
        rule: SquarePickupRule,
    ): ValidationErrorMap | null {
        const errorMap = new ValidationErrorMap(link.id);
        if (
            rule.pickupHandling === 'deliver_to_spot' &&
            pickupDestinationAddress(link, rule) == null
        ) {
            errorMap.addError('MISSING_PROPERTY', undefined, [
                'deliveryAddressOverride',
            ]);
        }
        return errorMap.isEmpty() ? null : errorMap;
    }
}
