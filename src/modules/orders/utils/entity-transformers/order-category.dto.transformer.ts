import { plainToInstance } from 'class-transformer';
import { OrderCategoryDto } from '../../dto/order-category/order-category.dto';
import { OrderCategory } from '../../entities/order-category.entity';

/**
 * The full DTO echoing the category, `version` included. `merge` replaces
 * fields. Internal callers and specs build full requests through this.
 */
export function orderCategoryToDto(
    entity: OrderCategory,
    merge: Partial<OrderCategoryDto> = {},
): OrderCategoryDto {
    return plainToInstance(OrderCategoryDto, {
        businessId: entity.businessId,
        name: entity.name,
        version: entity.version,
        ...merge,
    });
}
