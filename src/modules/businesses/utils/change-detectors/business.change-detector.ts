import { Injectable } from '@nestjs/common';
import {
    ChangeDetectionResult,
    ChangeDetectorBase,
    ChangeDetectorChange,
    MutablePartial,
} from '../../../../common/base/change-detector.base';
import { UpdateBusinessDto } from '../../dto/update-business.dto';
import { Business } from '../../entities/business.entity';

@Injectable()
export class BusinessChangeDetector extends ChangeDetectorBase<
    Business,
    UpdateBusinessDto
> {
    detect(
        entity: Business,
        dto: UpdateBusinessDto,
    ): ChangeDetectionResult<UpdateBusinessDto> {
        const patch: MutablePartial<UpdateBusinessDto> = {};
        const changes: ChangeDetectorChange[] = [];

        if (!this.unchanged(entity.name, dto.name)) {
            patch.name = dto.name;
            changes.push({
                op: 'scalar',
                path: 'name',
                previousValue: entity.name,
                nextValue: dto.name,
            });
        }

        return {
            patch,
            hasChanges: changes.length > 0,
            changes,
        };
    }
}
