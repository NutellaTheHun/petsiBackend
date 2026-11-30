import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    ValidatorBase,
    ValidatorContext,
} from '../../../common/base/validator.base';
import { ValidationErrorMap } from '../../../common/validation/validation-error';
import { RequestContextService } from '../../request-context/RequestContextService';
import { InventoryAreaDto } from '../dto/inventory-area/inventory-area.dto';
import {
    InventoryArea,
    InventoryAreaEntity,
} from '../entities/inventory-area.entity';

/**
 * Validates the full `InventoryAreaDto` against the stored area
 * (`ctx.stored`; none on create). An area's location never changes (an
 * echoed `locationId` passes, a changed one is `IMMUTABLE_FIELD`), and its
 * name is unique within that location.
 */
@Injectable()
export class InventoryAreaValidator extends ValidatorBase<InventoryAreaEntity> {
    constructor(
        @InjectRepository(InventoryArea)
        private readonly repo: Repository<InventoryArea>,
        requestContextService: RequestContextService,
    ) {
        super(repo, 'InventoryArea', requestContextService);
    }

    protected async validateRequest(
        dto: InventoryAreaDto,
        ctx: ValidatorContext<InventoryArea>,
    ): Promise<ValidationErrorMap> {
        const { stored } = ctx;
        const id = stored?.id ?? 'root';
        const errorMap = new ValidationErrorMap(id);

        this.helper.enforceUnchanged(
            stored?.locationId,
            dto.locationId,
            'locationId',
            errorMap,
        );

        // the stored location on update, so a rejected change can't move
        // the uniqueness check to another location
        await this.helper.enforceUnique(
            dto.name,
            this.repo,
            'name',
            errorMap,
            id,
            {
                locationId: stored?.locationId ?? dto.locationId,
            },
        );

        return errorMap;
    }
}
