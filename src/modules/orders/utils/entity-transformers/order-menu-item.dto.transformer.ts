import { plainToInstance } from 'class-transformer';
import { OrderContainerItemRowDto } from '../../dto/order-container-item/order-container-item-row.dto';
import { OrderMenuItemRowDto } from '../../dto/order-menu-item/order-menu-item-row.dto';
import { OrderContainerItem } from '../../entities/order-container-item.entity';
import { OrderMenuItem } from '../../entities/order-menu-item.entity';

/** A contained item as a full row (with its `id`). */
export function orderContainerItemToRowDto(
    contained: OrderContainerItem,
    merge: Partial<OrderContainerItemRowDto> = {},
): OrderContainerItemRowDto {
    return plainToInstance(OrderContainerItemRowDto, {
        id: contained.id,
        containedMenuItemId: contained.containedMenuItem.id,
        containedItemSizeId: contained.containedItemSize.id,
        quantity: Number(contained.quantity),
        ...merge,
    });
}

/**
 * An order item as a full row (with its `id`), echoing its contained items
 * as full rows unless `merge` replaces them. Needs `menuItem`, `size` and
 * `containerOrderMenuItems` (eager) loaded.
 */
export function orderMenuItemToRowDto(
    item: OrderMenuItem,
    merge: Partial<OrderMenuItemRowDto> = {},
): OrderMenuItemRowDto {
    return plainToInstance(OrderMenuItemRowDto, {
        id: item.id,
        menuItemId: item.menuItem.id,
        sizeId: item.size?.id ?? null,
        quantity: item.quantity,
        containerOrderMenuItems: (item.containerOrderMenuItems ?? []).map(
            (contained) => orderContainerItemToRowDto(contained),
        ),
        ...merge,
    });
}
