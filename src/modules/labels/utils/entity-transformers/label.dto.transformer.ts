import { plainToInstance } from 'class-transformer';
import { LabelDto } from '../../dto/label/label.dto';
import { Label } from '../../entities/label.entity';

/**
 * The full DTO echoing the label, `version` included (`menuItem` and
 * `labelType` must be loaded). `merge` replaces fields. A label whose label
 * type was deleted (`SET NULL`) has no `labelTypeId` to echo, so the caller
 * must merge one in.
 */
export function labelToDto(
    label: Label,
    merge: Partial<LabelDto> = {},
): LabelDto {
    return plainToInstance(LabelDto, {
        imageUrl: label.imageUrl,
        menuItemId: label.menuItem.id,
        labelTypeId: label.labelType?.id,
        version: label.version,
        ...merge,
    });
}
