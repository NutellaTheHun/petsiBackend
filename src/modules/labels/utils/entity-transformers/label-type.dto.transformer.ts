import { plainToInstance } from 'class-transformer';
import { LabelTypeDto } from '../../dto/label-type/label-type.dto';
import { LabelType } from '../../entities/label-type.entity';

/** The full DTO echoing the label type, `version` included. `merge` replaces fields. */
export function labelTypeToDto(
    labelType: LabelType,
    merge: Partial<LabelTypeDto> = {},
): LabelTypeDto {
    return plainToInstance(LabelTypeDto, {
        businessId: labelType.businessId,
        name: labelType.name,
        length: labelType.length,
        width: labelType.width,
        version: labelType.version,
        ...merge,
    });
}
