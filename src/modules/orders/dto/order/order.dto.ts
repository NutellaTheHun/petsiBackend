import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    IsArray,
    IsBoolean,
    IsDate,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    ValidateNested,
} from 'class-validator';
import { RequiredNullable } from '../../../../common/decorators/RequiredNullable';
import { EntityId } from '../../../../common/types';
import { OrderCategory } from '../../entities/order-category.entity';
import { FULFILLMENT_TYPES } from '../../utils/fulfillment-types';
import {
    OCCURRENCE_STATES,
    OCCURRENCE_TYPES,
} from '../../utils/occurence-types';
import { ORDER_STATUSES } from '../../utils/order-statuses';
import {
    ORDERED_ITEMS_DESCRIPTION,
    OrderMenuItemRowDto,
} from '../order-menu-item/order-menu-item-row.dto';
import {
    RECURRENCE_SCHEDULE_DESCRIPTION,
    RecurringOrderScheduleDto,
} from '../recurring-order-schedule/recurring-order-schedule.dto';

/**
 * The full order, for both `POST` and `PUT`. Every field is required
 * (nullable ones too: `null` clears them), `orderedItems` and each row's
 * `containerOrderMenuItems` are full sets, and `recurrenceSchedule` is a
 * required single nullable child (`null` removes it). `locationId` is echoed
 * on update (a change is `IMMUTABLE_FIELD`). `version` is required on `PUT`
 * and ignored on `POST`.
 *
 * The recurrence fields (`occurrenceType`, `occurrenceState`,
 * `templateOrderId`, `recurrenceDate`) are still optional: they become
 * server-managed and leave this DTO.
 */
export class OrderDto {
    @ApiProperty({
        description: 'Name of the owner of the order',
        example: 'John Smith',
    })
    @IsString()
    @IsNotEmpty()
    readonly recipient: string;

    @ApiProperty({
        description: 'Date the order is to be available or delivered.',
        example: '2025-06-08T20:26:45.883Z',
    })
    @Type(() => Date)
    @IsDate()
    readonly fulfillmentDate: Date;

    @ApiProperty({
        enum: Object.values(FULFILLMENT_TYPES),
        description: "Method of Order's dispersal.",
        example: 'delivery',
    })
    @IsString()
    @IsIn(Object.values(FULFILLMENT_TYPES))
    readonly fulfillmentType: string;

    @ApiProperty({
        description:
            'Name of who is picking up the order or reciving the delivery',
        example: 'Jane Doe',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly fulfillmentContactName: string | null;

    @ApiProperty({
        description:
            'for delivery contact information. Required (non-null) on a delivery order.',
        example: '123 main st',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly deliveryAddress: string | null;

    @ApiProperty({
        description:
            'for delivery contact information. Required (non-null) on a delivery order.',
        example: '1234568',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly phoneNumber: string | null;

    @ApiProperty({
        description: 'for delivery contact information',
        example: 'email@email.com',
        type: 'string',
        format: 'email',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly email: string | null;

    @ApiProperty({
        description: 'special instruction for order',
        example: 'note information',
        type: 'string',
        nullable: true,
    })
    @RequiredNullable()
    @IsString()
    readonly note: string | null;

    @ApiProperty({
        description:
            'A frozen order is inactive and is not included for typical buisness logic opeations. Not included in aggregates or reports.',
        example: false,
        type: 'boolean',
    })
    @IsBoolean()
    readonly isFrozen: boolean;

    @ApiProperty({
        enum: Object.values(ORDER_STATUSES),
        example: 'ACTIVE',
        description:
            'The status of the order. Cancelled orders are not included in reports or default order lists. Cancelling is a PUT with status CANCELLED.',
        type: 'string',
    })
    @IsString()
    @IsIn(Object.values(ORDER_STATUSES))
    readonly status: string;

    @ApiProperty({
        example: 1,
        description:
            "Id of the order's OrderCategory, in the order location's business. `null` for none.",
        type: 'number',
        nullable: true,
    })
    @RequiredNullable()
    @IsInt()
    @IsPositive()
    readonly categoryId: EntityId<OrderCategory> | null;

    @ApiProperty({
        description:
            'Id of the Location this order belongs to. Set on create and echoed on update (a change is `IMMUTABLE_FIELD`).',
        example: 1,
    })
    @IsInt()
    readonly locationId: number;

    @ApiProperty({
        description: ORDERED_ITEMS_DESCRIPTION,
        type: () => [OrderMenuItemRowDto],
        example: [
            {
                id: 5,
                menuItemId: 10,
                sizeId: 2,
                quantity: 1,
                containerOrderMenuItems: [
                    {
                        id: 7,
                        containedMenuItemId: 2,
                        containedItemSizeId: 3,
                        quantity: 4,
                    },
                    {
                        containedMenuItemId: 5,
                        containedItemSizeId: 3,
                        quantity: 2,
                    },
                ],
            },
            {
                menuItemId: 2,
                sizeId: 3,
                quantity: 4,
                containerOrderMenuItems: [],
            },
        ],
    })
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => OrderMenuItemRowDto)
    readonly orderedItems: OrderMenuItemRowDto[];

    @ApiProperty({
        description: RECURRENCE_SCHEDULE_DESCRIPTION,
        type: () => RecurringOrderScheduleDto,
        nullable: true,
    })
    @RequiredNullable()
    @ValidateNested()
    @Type(() => RecurringOrderScheduleDto)
    readonly recurrenceSchedule: RecurringOrderScheduleDto | null;

    @ApiPropertyOptional({
        example: 1,
        description:
            'The unique identifier of the template order that this occurence is based on',
        type: 'number',
        nullable: true,
    })
    @IsNumber()
    @IsOptional()
    readonly templateOrderId?: number | null;

    @ApiPropertyOptional({
        enum: Object.values(OCCURRENCE_TYPES),
        example: 'TEMPLATE',
        description: 'The type of the occurence',
        type: 'string',
        nullable: true,
    })
    @IsString()
    @IsOptional()
    @IsIn(Object.values(OCCURRENCE_TYPES))
    readonly occurrenceType?: string | null;

    @ApiPropertyOptional({
        enum: Object.values(OCCURRENCE_STATES),
        example: 'GENERATED',
        description: 'The state of the occurence',
        type: 'string',
        nullable: true,
    })
    @IsString()
    @IsOptional()
    @IsIn(Object.values(OCCURRENCE_STATES))
    readonly occurrenceState?: string | null;

    @ApiPropertyOptional({
        example: '2025-01-01',
        description:
            'The original of the occurence, used to properly regenerated orders',
        nullable: true,
    })
    @Type(() => Date)
    @IsDate()
    @IsOptional()
    readonly recurrenceDate?: Date | null;

    @ApiPropertyOptional({
        description:
            'The version last read. Required on update (a stale value is 409 `VERSION_CONFLICT`); ignored on create.',
        example: 1,
    })
    @IsOptional()
    @IsInt()
    @IsPositive()
    readonly version?: number;
}
